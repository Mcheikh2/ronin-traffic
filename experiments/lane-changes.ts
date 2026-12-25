/**
 * Lane-change rate against density for MOBIL with politeness p = 0 and p = 1, after Kesting,
 * Treiber and Helbing (2007), Section 3.2 and Fig. 3: two lanes, 20 % trucks, desired speeds
 * spread by +-20 %, symmetric rules, b_safe 4 m/s^2, threshold 0.1 m/s^2.
 *
 * Difference from the paper: a closed two-lane ring (density fixed by the vehicle count) instead
 * of a 10 km open road fed at the upstream end with an on-ramp at 7.5 km.
 */
import { carTruckMix, ringRoad } from "../src/index.ts";
import { ACCENT } from "../demo/ramp.ts";
import { type Context, type Outcome, fmt, mean, sd, table } from "./lib/common.ts";
import { renderFigure, type Series } from "./lib/svg.ts";

const LENGTH = 5000;
const LANES = 2;

interface Variant {
  readonly politeness: number;
  readonly cooldown: number;
}

export interface LaneCase {
  readonly politeness: number;
  readonly cooldown: number;
  readonly density: number;
  readonly seed: number;
  readonly vehicles: number;
  /** Lane changes per km of road (both lanes) per hour. */
  readonly rate: number;
  readonly meanSpeedKmh: number;
}

function runCase(v: Variant, density: number, seed: number, warm: number, measure: number): LaneCase {
  const mix = carTruckMix({ laneChange: { politeness: v.politeness, threshold: 0.1, bSafe: 4 } });
  const r = ringRoad({ length: LENGTH, lanes: LANES, densityPerKm: density, seed, mix, laneChangeCooldown: v.cooldown, recordTrips: false });
  r.sim.run(warm);
  const before = r.sim.stats.laneChanges;
  let speedSum = 0;
  let samples = 0;
  for (let t = 0; t < measure; t += 10) {
    r.sim.run(10);
    for (const veh of r.sim.vehicles()) speedSum += veh.v;
    samples += r.vehicleCount;
  }
  const changes = r.sim.stats.laneChanges - before;
  return {
    politeness: v.politeness,
    cooldown: v.cooldown,
    density: r.densityPerKm,
    seed,
    vehicles: r.vehicleCount,
    rate: changes / (LENGTH / 1000) / (measure / 3600),
    meanSpeedKmh: (speedSum / samples) * 3.6,
  };
}

export async function run(ctx: Context): Promise<Outcome> {
  const densities = ctx.quick ? [2, 6, 10, 15, 20, 30] : [1, 2, 4, 6, 8, 10, 12, 14, 16, 18, 20, 22, 25, 28, 32, 36, 40];
  const seeds = ctx.quick ? [1] : [1, 2, 3];
  const warm = ctx.quick ? 300 : 600;
  const measure = ctx.quick ? 600 : 1200;
  const variants: Variant[] = [
    { politeness: 0, cooldown: 0 },
    { politeness: 1, cooldown: 0 },
    { politeness: 0, cooldown: 3 },
    { politeness: 1, cooldown: 3 },
  ];
  const cases: LaneCase[] = [];
  for (const v of variants) {
    for (const d of densities) {
      const runs = seeds.map((s) => runCase(v, d, s, warm, measure));
      cases.push(...runs);
      ctx.log(`  p ${v.politeness} cooldown ${v.cooldown} s  ${String(d).padStart(2)} veh/km/lane  ${fmt(mean(runs.map((r) => r.rate)), 0)} ± ${fmt(sd(runs.map((r) => r.rate)), 0)} changes/(km h)`);
    }
  }
  const curve = (v: Variant): Array<{ d: number; m: number; s: number }> =>
    densities.map((d) => {
      const rs = cases.filter((c) => c.politeness === v.politeness && c.cooldown === v.cooldown && c.density === d).map((c) => c.rate);
      return { d, m: mean(rs), s: sd(rs) };
    });
  const style: Array<Pick<Series, "line" | "marker" | "color">> = [
    { line: { color: "#111", width: 1.3 }, marker: "dot", color: "#111" },
    { line: { color: "#111", width: 1.3, dash: "5 3" }, marker: "circle", color: "#111" },
    { line: { color: ACCENT, width: 1 }, marker: "square", color: ACCENT },
    { line: { color: ACCENT, width: 1, dash: "5 3" }, marker: "open-square", color: ACCENT },
  ];
  const series: Series[] = variants.map((v, i) => {
    const c = curve(v);
    return {
      label: `p = ${v.politeness}${v.cooldown ? `, ${v.cooldown} s between changes` : ", no wait between changes (as the paper)"}`,
      data: c.map((x) => [x.d, x.m] as const),
      errors: seeds.length > 1 ? c.map((x) => [x.m - x.s, x.m + x.s] as const) : undefined,
      markerSize: 3,
      ...style[i],
    } as Series;
  });
  const peaks = variants.map((v) => {
    const c = curve(v);
    const best = c.reduce((a, b) => (b.m > a.m ? b : a));
    const at30 = c.find((x) => x.d >= 28 && x.d <= 32);
    return { ...v, peak: best.m, at: best.d, at30: at30 ? at30.m : NaN };
  });
  const yMax = Math.max(1400, ...peaks.map((p) => p.peak)) * 1.1;
  const svg = renderFigure({
    id: "lanes",
    width: 900,
    height: 480,
    title: "MOBIL lane changes against density, politeness p = 0 and p = 1",
    subtitle: `Two-lane ${LENGTH / 1000} km ring, 20 % trucks, desired speeds +-20 %, IDM and MOBIL parameters of Kesting et al. 2007; ${seeds.length} seed(s), ${measure / 60} min after ${warm / 60} min warm-up.`,
    panels: [
      {
        x: { label: "Density (veh/km/lane)", min: 0, max: 42 },
        y: { label: "Lane changes per km per hour (both lanes)", min: 0, max: yMax },
        series,
        refLines: [
          { axis: "y", value: 1100, from: 10, to: 15, color: "#111", dash: "1 2", legend: "Kesting et al. 2007, Fig. 3 (open road): peaks ≈ 1100 and ≈ 600" },
          { axis: "y", value: 600, from: 10, to: 15, color: "#111", dash: "1 2" },
        ],
        legendAt: [22.5, yMax * 0.97],
      },
    ],
    footnote: [seeds.length > 1 ? "Points: mean over seeds; bars: one standard deviation. The paper's peaks are read from its figure text, not measured here." : "Quick run: one seed."],
  });
  const markdown = [
    `Configuration: closed ${LENGTH / 1000} km ring with ${LANES} lanes, vehicles placed round-robin on the lanes at equal spacing. IDM: T 1.2 s, a 1.5 m/s², b 2 m/s², s0 2 m, δ 4; cars v0 120 km/h, length 4 m; trucks v0 80 km/h, length 12 m; 20 % trucks; every desired speed multiplied by a uniform factor in [0.8, 1.2]. MOBIL symmetric rules with b_safe 4 m/s², Δa_th 0.1 m/s², politeness 0 or 1; lane changes evaluated every 0.25 s step. Seeds ${seeds.join(", ")}; ${warm / 60} min warm-up, then lane changes counted for ${measure / 60} min. "Wait" is the minimum time between two lane changes of one vehicle (0 = the paper's setting; 3 s is this project's default).`,
    "",
    table(
      ["Variant", "Peak rate (1/(km h))", "at density (veh/km/lane)", "rate near 30 veh/km/lane", "Kesting et al. 2007 (open road)"],
      peaks.map((p) => [
        `p = ${p.politeness}, wait ${p.cooldown} s`,
        fmt(p.peak, 0),
        String(p.at),
        `${fmt(p.at30, 0)} (${fmt((100 * p.at30) / p.peak, 0)} % of peak)`,
        p.politeness === 0 ? "≈ 1100 at 10-15 veh/km/lane" : "≈ 600 at 10-15 veh/km/lane",
      ]),
      ["l", "r", "r", "r", "l"],
    ),
    "",
    table(
      ["Density (veh/km/lane)", ...variants.map((v) => `p = ${v.politeness}, wait ${v.cooldown} s`)],
      densities.map((d) => [
        String(d),
        ...variants.map((v) => {
          const rs = cases.filter((c) => c.politeness === v.politeness && c.cooldown === v.cooldown && c.density === d).map((c) => c.rate);
          return seeds.length > 1 ? `${fmt(mean(rs), 0)} ± ${fmt(sd(rs), 0)}` : fmt(mean(rs), 0);
        }),
      ]),
    ),
    "",
    "![Lane-change rate against density](../experiments/results/lane-changes.svg)",
  ].join("\n");
  return { id: "lanes", markdown, data: { length: LENGTH, lanes: LANES, warm, measure, seeds, cases, peaks }, files: { "lane-changes.svg": svg } };
}
