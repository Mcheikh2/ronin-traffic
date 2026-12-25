/**
 * Validation of the simulator against linear stability theory: on a ring, a tiny perturbation of
 * a homogeneous state grows (or decays) at the rate of the least stable eigenmode of the
 * linearised IDM. The rate is computed independently in src/stability.ts and compared here with
 * the slope of log(speed standard deviation) in the simulation.
 */
import { IDM_TREIBER_2000 as P, ringGrowthRate, ringRoad } from "../src/index.ts";
import { ACCENT } from "../demo/ramp.ts";
import { type Context, type Outcome, fmt, linearFit, table } from "./lib/common.ts";
import { renderFigure, type Series } from "./lib/svg.ts";

const LENGTH = 2000;

export interface GrowthCase {
  readonly dt: number;
  readonly density: number;
  readonly vehicles: number;
  readonly predicted: number;
  readonly mode: number;
  readonly measured: number;
  readonly ratio: number;
  readonly fitPoints: number;
  readonly series: Array<[number, number]>;
}

function stdSpeed(speeds: number[]): number {
  const m = speeds.reduce((a, b) => a + b, 0) / speeds.length;
  return Math.sqrt(speeds.reduce((a, b) => a + (b - m) ** 2, 0) / speeds.length);
}

function runCase(density: number, dt: number): GrowthCase {
  const r = ringRoad({ length: LENGTH, densityPerKm: density, seed: 1, speedDrop: 1e-4, perturbedVehicle: 0, dt, recordTrips: false });
  const n = r.vehicleCount;
  const pred = ringGrowthRate(P, n / LENGTH, n);
  const series: Array<[number, number]> = [];
  for (let t = 0; t <= 3600; t += 5) {
    const s = stdSpeed([...r.sim.vehicles()].map((v) => v.v));
    series.push([t, s]);
    if (s > 2) break;
    r.sim.run(5);
  }
  // Growing: the window where the perturbation is small but above round-off. Decaying: the tail,
  // where only the least damped mode is left.
  const pts = pred.rate > 0 ? series.filter(([t, s]) => t > 120 && s > 1e-7 && s < 1e-2) : series.filter(([t, s]) => t >= 300 && s > 1e-11);
  const fit = pts.length > 5 ? linearFit(pts.map((p) => p[0]), pts.map((p) => Math.log(p[1]))) : { b: NaN };
  return { dt, density, vehicles: n, predicted: pred.rate, mode: pred.mode, measured: fit.b, ratio: fit.b / pred.rate, fitPoints: pts.length, series };
}

export async function run(ctx: Context): Promise<Outcome> {
  const densities = ctx.quick ? [15, 25, 40, 80] : [15, 20, 25, 30, 40, 60, 80, 100, 120];
  const dts = ctx.quick ? [0.25] : [0.25, 0.1];
  const cases: GrowthCase[] = [];
  for (const dt of dts) {
    for (const d of densities) {
      const c = runCase(d, dt);
      cases.push(c);
      ctx.log(`  dt ${dt} ${String(d).padStart(3)} veh/km  predicted ${c.predicted.toExponential(3)} /s  measured ${c.measured.toExponential(3)} /s  ratio ${fmt(c.ratio, 3)}`);
    }
  }
  const fine = Math.min(...dts);
  const shown = [15, 25, 40, 80];
  const dashes = ["", "6 3", "2 2", "9 3 2 3"];
  const series: Series[] = [];
  shown.forEach((d, i) => {
    const c = cases.find((x) => x.dt === fine && x.density === d);
    if (!c) return;
    series.push({ label: `${d} veh/km, simulated`, data: c.series.filter(([, s]) => s > 1e-12).map(([t, s]) => [t / 60, s] as const), line: { color: "#111", width: 1.2, ...(dashes[i] ? { dash: dashes[i] } : {}) }, marker: "none" });
  });
  const theory: Series[] = shown.flatMap((d) => {
    const c = cases.find((x) => x.dt === fine && x.density === d);
    if (!c) return [];
    const anchor = c.series.find(([t]) => t === 600);
    if (!anchor) return [];
    const t1 = 300;
    const t2 = c.predicted > 0 ? Math.min(3600, 600 + Math.log(0.5 / anchor[1]) / c.predicted) : 3000;
    const at = (t: number): number => anchor[1] * Math.exp(c.predicted * (t - 600));
    return [{ data: [[t1 / 60, at(t1)], [t2 / 60, at(t2)]] as const, line: { color: ACCENT, width: 1.6, dash: "3 3" }, marker: "none" as const }];
  });
  if (theory.length) theory[0] = { ...(theory[0] as Series), label: "linear theory (slope of least stable mode)" };
  const svg = renderFigure({
    id: "growth",
    width: 900,
    height: 470,
    title: "Growth of a tiny perturbation on a 2 km ring: simulation against linear stability theory",
    subtitle: `IDM, Treiber et al. 2000 parameters; one vehicle starts 1e-4 m/s slow; dt ${fine} s; theory lines anchored at t = 10 min.`,
    panels: [
      {
        x: { label: "Time (min)", min: 0, max: 60 },
        y: { label: "Standard deviation of vehicle speeds (m/s)", min: 1e-9, max: 10, log: true },
        series: [...series, ...theory],
        legend: "bottom-right",
      },
    ],
    footnote: ["15 veh/km is string stable: the perturbation decays. The others are unstable and grow until vehicles stop (nonlinear saturation)."],
  });
  const markdown = [
    `Configuration: ${LENGTH} m single-lane ring, IDM with Treiber et al. (2000) Table I, seed 1, one vehicle (index 0) starts 1e-4 m/s below the equilibrium speed. The measured rate is the least-squares slope of ln(standard deviation of speeds), sampled every 5 s, over the window where it lies between 1e-7 and 1e-2 m/s (growing cases, after the first 2 min) or from 5 min until it falls to 1e-11 m/s, a hundred times above the round-off floor (decaying cases). The predicted rate is the largest real part over all Fourier modes of the linearised ring (src/stability.ts, \`ringGrowthRate\`).`,
    "",
    table(
      ["dt (s)", "ρ (veh/km)", "N", "predicted rate (1/s)", "measured rate (1/s)", "measured / predicted", "fit points"],
      cases.map((c) => [String(c.dt), String(c.density), String(c.vehicles), c.predicted.toExponential(3), c.measured.toExponential(3), fmt(c.ratio, 3), String(c.fitPoints)]),
    ),
    "",
    "![Growth of a tiny perturbation](../experiments/results/growth.svg)",
  ].join("\n");
  return {
    id: "growth",
    markdown,
    data: { length: LENGTH, cases: cases.map((c) => ({ ...c, series: c.series.filter((_, i) => i % 6 === 0) })) },
    files: { "growth.svg": svg },
  };
}
