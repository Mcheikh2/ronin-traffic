/**
 * On-ramp merge as a bottleneck: two-lane main road, 300 m acceleration lane, ramp demand fixed,
 * main-road demand swept. Measured: flow downstream of the merge, speeds upstream, and the queue
 * that builds at the entry once demand exceeds what the merge can pass.
 */
import { onRampMerge } from "../src/index.ts";
import { ACCENT } from "../demo/ramp.ts";
import { type Context, type Outcome, fmt, mean, sd, table } from "./lib/common.ts";
import { renderFigure } from "./lib/svg.ts";

const RAMP = 600;

interface RampRun {
  readonly downstream: number;
  readonly upstreamSpeed: number;
  readonly beforeMergeSpeed: number;
  readonly waiting: number;
}

function runCase(mainInflow: number, seed: number, warm: number, measure: number): RampRun {
  const s = onRampMerge({ mainInflow, rampInflow: RAMP, seed, recordTrips: false });
  s.sim.run(warm);
  for (const d of Object.values(s.detectors)) d.reset(s.sim.time);
  s.sim.run(measure);
  return {
    downstream: s.detectors.downstream.flowPerHour(s.sim.time),
    upstreamSpeed: s.detectors.upstream.harmonicMeanSpeed() * 3.6,
    beforeMergeSpeed: s.detectors.beforeMerge.harmonicMeanSpeed() * 3.6,
    waiting: s.sim.waitingCount,
  };
}

export async function run(ctx: Context): Promise<Outcome> {
  const mains = ctx.quick ? [1600, 2800, 3600] : [1200, 1600, 2000, 2400, 2800, 3200, 3600, 4000];
  const seeds = ctx.quick ? [1] : [1, 2, 3];
  const warm = ctx.quick ? 300 : 600;
  const measure = ctx.quick ? 900 : 1800;
  const rows: Array<{ main: number; runs: RampRun[] }> = [];
  for (const main of mains) {
    const runs = seeds.map((seed) => runCase(main, seed, warm, measure));
    rows.push({ main, runs });
    ctx.log(
      `  main ${main} + ramp ${RAMP} veh/h: downstream ${fmt(mean(runs.map((r) => r.downstream)), 0)} veh/h, upstream ${fmt(mean(runs.map((r) => r.upstreamSpeed)), 0)} km/h, before merge ${fmt(mean(runs.map((r) => r.beforeMergeSpeed)), 0)} km/h, waiting ${fmt(mean(runs.map((r) => r.waiting)), 0)}`,
    );
  }
  const m = (r: { runs: RampRun[] }, k: keyof RampRun): number => mean(r.runs.map((x) => x[k]));
  const top = (Math.max(...mains) + RAMP) * 1.05;
  const svg = renderFigure({
    id: "onramp",
    width: 1000,
    height: 440,
    title: "On-ramp merge: flow past the merge and speed upstream as main-road demand rises",
    subtitle: `Two-lane main road, 300 m acceleration lane, ramp demand ${RAMP} veh/h; Kesting et al. 2007 car/truck mix, MOBIL p 0.25; ${seeds.length} seed(s), ${measure / 60} min after ${warm / 60} min warm-up.`,
    panels: [
      {
        title: "(a) Flow 100 m before the end of the road",
        x: { label: "Total demand, main road + ramp (veh/h)", min: 0, max: top },
        y: { label: "Flow (veh/h)", min: 0, max: top },
        series: [
          { label: "flow = demand", data: [[0, 0], [top, top]], line: { color: "#9a9a9a", width: 0.8, dash: "3 3" }, marker: "none" },
          { label: "measured", data: rows.map((r) => [r.main + RAMP, m(r, "downstream")] as const), line: { color: "#111", width: 1.3 }, marker: "dot" },
        ],
        legend: "top-left",
      },
      {
        title: "(b) Harmonic mean speed at the loop detectors",
        x: { label: "Total demand, main road + ramp (veh/h)", min: 0, max: top },
        y: { label: "Speed (km/h)", min: 0, max: 130 },
        series: [
          { label: "1600 m before the merge (x = 1000 m)", data: rows.map((r) => [r.main + RAMP, m(r, "upstreamSpeed")] as const), line: { color: "#111", width: 1.3 }, marker: "dot" },
          { label: "100 m before the merge", data: rows.map((r) => [r.main + RAMP, m(r, "beforeMergeSpeed")] as const), line: { color: ACCENT, width: 1.3, dash: "5 3" }, marker: "open-square", color: ACCENT },
        ],
        legend: "bottom-left",
      },
    ],
  });
  const markdown = [
    `Configuration: main road 4000 m with 2 through lanes; acceleration lane from 2600 to 2900 m; ramp 250 m long, demand ${RAMP} veh/h; Poisson arrivals; Kesting et al. (2007) car/truck mix (20 % trucks, ±20 % desired speeds), MOBIL politeness 0.25, merging vehicles use politeness 0 on the closing lane. Loop detectors at 1000 m (upstream), 2500 m (100 m before the merge) and 3900 m (downstream). Seeds ${seeds.join(", ")}; ${warm / 60} min warm-up, ${measure / 60} min measured.`,
    "",
    table(
      ["Main demand (veh/h)", "Total demand (veh/h)", "Downstream flow (veh/h)", "Speed at 1000 m (km/h)", "Speed before merge (km/h)", "Vehicles waiting at entries (end)"],
      rows.map((r) => [
        String(r.main),
        String(r.main + RAMP),
        `${fmt(m(r, "downstream"), 0)}${seeds.length > 1 ? ` ± ${fmt(sd(r.runs.map((x) => x.downstream)), 0)}` : ""}`,
        fmt(m(r, "upstreamSpeed"), 1),
        fmt(m(r, "beforeMergeSpeed"), 1),
        fmt(m(r, "waiting"), 0),
      ]),
    ),
    "",
    "![On-ramp bottleneck](../experiments/results/onramp.svg)",
  ].join("\n");
  return { id: "onramp", markdown, data: { ramp: RAMP, seeds, warm, measure, rows }, files: { "onramp.svg": svg } };
}
