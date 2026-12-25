/**
 * Stability diagram and fundamental diagram on a single-lane ring road, after Treiber, Hennecke
 * and Helbing (2000), Section II.D and Fig. 4: for each homogeneous density, apply a very small
 * and a large localized perturbation, run until the state is stationary, then record the smallest
 * and largest local density, the ring-average flow, and the speed at which jams travel.
 */
import {
  equilibriumCapacity,
  equilibriumDiagram,
  equilibriumFlow,
  IDM_TREIBER_2000 as P,
  jamDensity,
  ringGrowthRate,
  ringRoad,
  unstableDensityRanges,
  type Vehicle,
} from "../src/index.ts";
import { ACCENT } from "../demo/ramp.ts";
import { type Context, type Outcome, fmt, linearFit, mean, sd, table } from "./lib/common.ts";
import { patternVelocity, sampleRing, speedProfile } from "./lib/ringprobe.ts";
import { renderFigure, type Series } from "./lib/svg.ts";

const LENGTH = 4000;
const SAMPLE_EVERY = 5;
const BIN = 10;
const LAG = 12; // samples: 60 s

export type Perturbation = "small" | "large";
export type State = "homogeneous" | "oscillating" | "jammed";

export interface RingCase {
  readonly density: number;
  readonly vehicles: number;
  readonly perturbation: Perturbation;
  readonly state: State;
  readonly rhoMin: number;
  readonly rhoMax: number;
  /** Ring-average flow rho * mean speed, veh/h. */
  readonly flow: number;
  readonly meanSpeedKmh: number;
  readonly stdSpeed: number;
  readonly jams: number;
  /** Propagation velocity of the speed pattern, km/h (NaN when homogeneous). */
  readonly patternKmh: number;
  /** Growth rate of the least stable mode of this finite ring (linear theory), 1/s. */
  readonly linearRate: number;
}

function runCase(density: number, perturbation: Perturbation, warm: number, measure: number, dt = 0.25): RingCase {
  const r = ringRoad({
    dt,
    length: LENGTH,
    densityPerKm: density,
    seed: 1,
    speedDrop: perturbation === "small" ? 0.01 : 0,
    perturbedVehicle: 0,
    recordTrips: false,
  });
  if (perturbation === "large") {
    const first = r.link.lanes[0]?.vehicles[0] as Vehicle;
    r.sim.brake(first, 9, 15); // brake as hard as the model allows and stand still until t = 15 s
  }
  r.sim.run(warm);
  const samples = [];
  const profiles: Float64Array[] = [];
  for (let t = 0; t < measure; t += SAMPLE_EVERY) {
    samples.push(sampleRing(r.link));
    profiles.push(speedProfile(r.link, LENGTH / BIN));
    r.sim.run(SAMPLE_EVERY);
  }
  const stdSpeed = mean(samples.map((s) => s.stdV));
  const anyStopped = samples.some((s) => s.stopped > 0);
  const state: State = stdSpeed < 0.05 ? "homogeneous" : anyStopped ? "jammed" : "oscillating";
  const meanV = mean(samples.map((s) => s.meanV));
  const n = r.vehicleCount;
  return {
    density: r.densityPerKm,
    vehicles: n,
    perturbation,
    state,
    rhoMin: mean(samples.map((s) => s.rhoMin)),
    rhoMax: mean(samples.map((s) => s.rhoMax)),
    flow: r.densityPerKm * meanV * 3.6,
    meanSpeedKmh: meanV * 3.6,
    stdSpeed,
    jams: Math.round(mean(samples.map((s) => s.jams))),
    patternKmh: state === "homogeneous" ? NaN : patternVelocity(profiles, BIN, SAMPLE_EVERY, LAG, 80) * 3.6,
    linearRate: ringGrowthRate(P, n / LENGTH, n).rate,
  };
}

/** Free-branch density where the line a + b rho meets the equilibrium flow (bisection). */
function meetFreeBranch(a: number, b: number): number {
  const cap = equilibriumCapacity(P).densityPerKm;
  const g = (k: number): number => equilibriumFlow(P, k / 1000) * 3600 - (a + b * k);
  let lo = 0.5;
  let hi = cap;
  if (g(lo) * g(hi) > 0) return NaN;
  for (let i = 0; i < 80; i++) {
    const mid = 0.5 * (lo + hi);
    if (g(lo) * g(mid) <= 0) hi = mid;
    else lo = mid;
  }
  return 0.5 * (lo + hi);
}

export async function run(ctx: Context): Promise<Outcome> {
  const densities = ctx.quick
    ? [10, 20, 25, 30, 40, 60, 80, 100, 120, 135]
    : [5, 10, 15, 17.5, 20, 22.5, 25, 27.5, 30, 35, 40, 45, 50, 55, 60, 70, 80, 90, 100, 110, 120, 125, 130, 135, 138, 140];
  const warm = ctx.quick ? 1800 : 7200;
  const measure = ctx.quick ? 600 : 1200;
  const cases: RingCase[] = [];
  for (const d of densities) {
    for (const kind of ["small", "large"] as const) {
      const c = runCase(d, kind, warm, measure);
      cases.push(c);
      ctx.log(
        `  ring ${fmt(d, 1).padStart(5)} veh/km ${kind.padEnd(5)}  ${c.state.padEnd(11)} rho ${fmt(c.rhoMin, 1)}..${fmt(c.rhoMax, 1)}  Q ${fmt(c.flow, 0)} veh/h  jams ${c.jams}  c ${fmt(c.patternKmh, 1)} km/h`,
      );
    }
  }

  const theoryRanges = unstableDensityRanges(P);
  const unstable = theoryRanges[0] ?? [NaN, NaN];
  const cap = equilibriumCapacity(P);
  const rhoJam = jamDensity(P) * 1000;
  const qAtEdge = equilibriumFlow(P, unstable[0] / 1000) * 3600;

  // Jam line: ring-average flow of jammed rings, 25..60 veh/km, large perturbation.
  const onLine = cases.filter((c) => c.perturbation === "large" && c.state === "jammed" && c.density >= 25 && c.density <= 60);
  const fit = onLine.length >= 3 ? linearFit(onLine.map((c) => c.density), onLine.map((c) => c.flow)) : { a: NaN, b: NaN, r2: NaN };
  const rhoOutFit = meetFreeBranch(fit.a, fit.b);
  const qOutFit = fit.a + fit.b * rhoOutFit;
  const rhoJamFit = -fit.a / fit.b;
  const jammed = cases.filter((c) => c.state === "jammed");
  const outCases = jammed.filter((c) => c.perturbation === "large" && c.density >= 20 && c.density <= 50);
  const rhoOutDirect = mean(outCases.map((c) => c.rhoMin));
  const qOutDirect = equilibriumFlow(P, rhoOutDirect / 1000) * 3600;
  const speeds = jammed.filter((c) => c.density >= 20 && c.density <= 50).map((c) => c.patternKmh);
  const smallJam = cases.filter((c) => c.perturbation === "small" && c.state !== "homogeneous").map((c) => c.density);
  const largeJam = cases.filter((c) => c.perturbation === "large" && c.state !== "homogeneous").map((c) => c.density);
  const metastable = densities.filter((d) => largeJam.includes(d) && !smallJam.includes(d));
  const finiteUnstable = cases.filter((c) => c.perturbation === "small" && c.linearRate > 0).map((c) => c.density);

  const summary = {
    jamDensityMeasured: mean(jammed.map((c) => c.rhoMax)),
    jamDensityTheory: rhoJam,
    jamLine: fit,
    rhoOutFit,
    qOutFit,
    rhoJamFit,
    rhoOutDirect,
    qOutDirect,
    patternSpeedMean: mean(speeds),
    patternSpeedSd: sd(speeds),
    patternSpeedCount: speeds.length,
    smallPerturbationGrew: smallJam,
    largePerturbationGrew: largeJam,
    metastable,
    linearUnstableInfinite: unstable,
    linearUnstableFiniteRing: finiteUnstable,
    capacity: cap,
    flowAtInstabilityEdge: qAtEdge,
  };

  // Numerical check: the same jammed rings with a smaller time step.
  const dtCheck = (ctx.quick ? [40] : [30, 40, 50]).map((d) => {
    const coarse = cases.find((c) => c.density === d && c.perturbation === "large");
    const fine = runCase(d, "large", warm, measure, 0.1);
    ctx.log(`  dt check ${d} veh/km: dt 0.1 rho_min ${fmt(fine.rhoMin, 2)} pattern ${fmt(fine.patternKmh, 1)} km/h`);
    return { density: d, coarse, fine };
  });

  // ---------------------------------------------------------------- charts
  const byKind = (k: Perturbation): RingCase[] => cases.filter((c) => c.perturbation === k);
  const diag: Series = { data: [[0, 0], [145, 145]], line: { color: "#9a9a9a", width: 0.8 }, marker: "none" };
  const stabilitySeries: Series[] = [
    diag,
    { label: "small perturbation: min", data: byKind("small").map((c) => [c.density, c.rhoMin] as const), line: false, marker: "dot", color: "#111" },
    { label: "small perturbation: max", data: byKind("small").map((c) => [c.density, c.rhoMax] as const), line: false, marker: "square", color: "#111", markerSize: 2.8 },
    { label: "large perturbation: min", data: byKind("large").map((c) => [c.density, c.rhoMin] as const), line: false, marker: "circle", color: ACCENT, markerSize: 4.2 },
    { label: "large perturbation: max", data: byKind("large").map((c) => [c.density, c.rhoMax] as const), line: false, marker: "open-square", color: ACCENT, markerSize: 4 },
  ];
  const eq = equilibriumDiagram(P, Array.from({ length: 286 }, (_, i) => i * 0.5)).map((p) => [p.densityPerKm, p.flowPerHour] as const);
  const fdSeries: Series[] = [
    { label: "equilibrium flow Qe(ρ)", data: eq, line: { color: "#111", width: 1 }, marker: "none" },
    { label: "jam line fit (large perturbation, 25-60 veh/km)", data: [[rhoOutFit, qOutFit], [rhoJamFit, 0]], line: { color: ACCENT, width: 1.2, dash: "5 3" }, marker: "none" },
    { label: "ring average, small perturbation", data: byKind("small").map((c) => [c.density, c.flow] as const), line: false, marker: "dot" },
    { label: "ring average, large perturbation", data: byKind("large").map((c) => [c.density, c.flow] as const), line: false, marker: "circle", color: ACCENT, markerSize: 4.2 },
  ];
  const svg = renderFigure({
    id: "ring-stability",
    width: 1120,
    height: 520,
    title: "Ring road, IDM (Treiber et al. 2000 parameters): stability diagram and fundamental diagram",
    subtitle: `4 km single-lane ring, dt 0.25 s, seed 1; state after ${warm / 60} min, averaged over the next ${measure / 60} min (samples every 5 s).`,
    panels: [
      {
        title: "(a) Smallest and largest local density after the transient",
        x: { label: "Initial homogeneous density ρh (veh/km)", min: 0, max: 145 },
        y: { label: "Local density 1/(gap + length) (veh/km)", min: 0, max: 165 },
        series: stabilitySeries,
        bands: [{ axis: "x", from: unstable[0], to: unstable[1], label: "linearly unstable, theory (infinite ring)" }],
        refLines: [{ axis: "y", value: rhoJam, legend: `1/(s0 + l) = ${fmt(rhoJam, 1)} veh/km: stopped, bumper to bumper at s0` }],
        legendAt: [33, 128],
      },
      {
        title: "(b) Ring-average flow",
        x: { label: "Initial homogeneous density ρh (veh/km)", min: 0, max: 145 },
        y: { label: "Flow (veh/h)", min: 0, max: 2000 },
        series: fdSeries,
        refLines: [{ axis: "y", value: 1689, from: 20, to: 60, legend: "Q_out = 1689 veh/h, Treiber et al. 2000 (Fig. 5)", dash: "2 2", color: "#111" }],
        legend: "top-right",
      },
    ],
    footnote: [
      `Jam line: least-squares fit of ring-average flow against density; slope ${fmt(fit.b, 1)} km/h, meets Qe(ρ) at ρout = ${fmt(rhoOutFit, 1)} veh/km, Q_out = ${fmt(qOutFit, 0)} veh/h; reaches zero flow at ${fmt(rhoJamFit, 1)} veh/km.`,
      `Small perturbation: one vehicle 0.01 m/s slower at t = 0. Large: one vehicle brakes at 9 m/s^2 and stands until t = 15 s. Hatched: string-unstable densities from the linear analysis (docs/EXPLANATION.md).`,
    ],
  });

  // ---------------------------------------------------------------- markdown
  const rows = densities.map((d) => {
    const s = cases.find((c) => c.density === d && c.perturbation === "small") as RingCase;
    const l = cases.find((c) => c.density === d && c.perturbation === "large") as RingCase;
    return [
      fmt(d, 1),
      String(s.vehicles),
      s.linearRate.toExponential(2),
      s.state,
      `${fmt(s.rhoMin, 1)} / ${fmt(s.rhoMax, 1)}`,
      fmt(s.flow, 0),
      l.state,
      `${fmt(l.rhoMin, 1)} / ${fmt(l.rhoMax, 1)}`,
      fmt(l.flow, 0),
      String(l.jams),
      fmt(l.patternKmh, 1),
    ];
  });
  const markdown = [
    `Configuration: single-lane ring of ${LENGTH} m, IDM with Table I of Treiber et al. (2000) (v0 120 km/h, T 1.6 s, a 0.73 m/s², b 1.67 m/s², δ 4, s0 2 m, l 5 m), ballistic update with dt 0.25 s, seed 1. Vehicles start evenly spaced at the equilibrium speed. Warm-up ${warm / 60} min, then ${measure / 60} min of samples every ${SAMPLE_EVERY} s. A ring is "homogeneous" when the mean speed standard deviation stays below 0.05 m/s, "jammed" when any vehicle is slower than 1 m/s, "oscillating" otherwise. The pattern speed is the shift that best correlates speed profiles 60 s apart (10 m bins).`,
    "",
    table(
      ["ρh (veh/km)", "N", "linear growth (1/s)", "small: state", "small: ρmin / ρmax", "small: Q (veh/h)", "large: state", "large: ρmin / ρmax", "large: Q (veh/h)", "jams", "pattern speed (km/h)"],
      rows,
    ),
    "",
    table(
      ["Quantity", "Measured here", "Treiber et al. 2000", "How it was measured"],
      [
        ["Density inside jams", `${fmt(summary.jamDensityMeasured, 1)} veh/km`, "ρjam = 140 veh/km", "largest local density, mean over jammed rings"],
        ["Outflow from jams Q_out", `${fmt(qOutFit, 0)} veh/h (jam line); ${fmt(qOutDirect, 0)} veh/h (Qe at ρmin)`, "1689 veh/h (Fig. 5, T = 1.6 s)", "jam-line fit meets Qe; or Qe at the smallest local density"],
        ["Density of the outflow ρ_out", `${fmt(rhoOutFit, 1)} veh/km (jam line); ${fmt(rhoOutDirect, 1)} veh/km (ρmin)`, "not given as a number", "as above, large perturbation, 20-50 veh/km"],
        ["Jam propagation velocity", `${fmt(fit.b, 1)} km/h (jam-line slope); ${fmt(summary.patternSpeedMean, 1)} ± ${fmt(summary.patternSpeedSd, 1)} km/h (pattern, n = ${speeds.length})`, "≈ −15 km/h", "slope of the fitted line; cross-correlation of speed profiles"],
        ["Small perturbation grew", smallJam.length ? `${fmt(Math.min(...smallJam), 1)} to ${fmt(Math.max(...smallJam), 1)} veh/km` : "never", "unstable for intermediate densities", "state after the warm-up"],
        ["Linear theory, unstable", `${fmt(unstable[0], 2)} to ${fmt(unstable[1], 2)} veh/km (infinite ring); ${finiteUnstable.length ? `${fmt(Math.min(...finiteUnstable), 1)} to ${fmt(Math.max(...finiteUnstable), 1)}` : "none"} of the tested densities on this ring`, "ρc2 to ρc3 = 140 veh/km", "string-stability criterion, finite-ring eigenvalues"],
        ["Metastable (only the large perturbation grew)", metastable.length ? metastable.map((d) => fmt(d, 1)).join(", ") + " veh/km" : "none of the tested densities", "ρc1 ≤ ρh ≤ ρc2", "both perturbations at every density"],
        ["Flow at the edge of linear stability", `Qe(${fmt(unstable[0], 2)}) = ${fmt(qAtEdge, 0)} veh/h`, "Q_out ≈ Q_c2", "equilibrium flow at the lower unstable edge"],
        ["Static capacity max Qe", `${fmt(cap.flowPerHour, 0)} veh/h at ${fmt(cap.densityPerKm, 1)} veh/km`, "Q_max ≈ Q_out for this parameter set (Fig. 4)", "golden-section search on Qe"],
      ],
      ["l", "l", "l", "l"],
    ),
    "",
    "Sensitivity to the time step (large perturbation; Q_out here is Qe at the smallest local density):",
    "",
    table(
      ["ρh (veh/km)", "dt 0.25 s: ρmin", "dt 0.1 s: ρmin", "dt 0.25 s: Q_out (veh/h)", "dt 0.1 s: Q_out (veh/h)", "dt 0.25 s: pattern (km/h)", "dt 0.1 s: pattern (km/h)", "dt 0.1 s: ring flow (veh/h)"],
      dtCheck.map((c) => [
        String(c.density),
        fmt(c.coarse?.rhoMin ?? NaN, 2),
        fmt(c.fine.rhoMin, 2),
        fmt(equilibriumFlow(P, (c.coarse?.rhoMin ?? NaN) / 1000) * 3600, 0),
        fmt(equilibriumFlow(P, c.fine.rhoMin / 1000) * 3600, 0),
        fmt(c.coarse?.patternKmh ?? NaN, 1),
        fmt(c.fine.patternKmh, 1),
        fmt(c.fine.flow, 0),
      ]),
    ),
    "",
    "![Stability diagram and fundamental diagram](../experiments/results/ring-stability.svg)",
  ].join("\n");

  return { id: "ring", markdown, data: { length: LENGTH, warm, measure, cases, summary, dtCheck: dtCheck.map((c) => ({ density: c.density, fine: c.fine })) }, files: { "ring-stability.svg": svg } };
}
