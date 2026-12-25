/**
 * Simulation cost per step against vehicle count, in Node.js (V8, the same engine as Chrome).
 * Rendering cost is measured separately in the browser by experiments/browser-bench.ts.
 */
import { carTruckMix, ringRoad, signalGrid, type Simulation } from "../src/index.ts";
import { ACCENT } from "../demo/ramp.ts";
import { type Context, type Outcome, fmt, median, table } from "./lib/common.ts";
import { renderFigure, type Series } from "./lib/svg.ts";

const FRAME_MS = 1000 / 60;

export interface PerfPoint {
  readonly scenario: string;
  readonly vehicles: number;
  readonly msPerStep: number;
  readonly batchesMs: number[];
}

/** Median wall time of one step over `batches` batches of at least ~120 ms each. */
function timeSteps(sim: Simulation, batches: number): { median: number; all: number[] } {
  for (let i = 0; i < 20; i++) sim.step();
  let t0 = performance.now();
  for (let i = 0; i < 5; i++) sim.step();
  const per = Math.max(1e-4, (performance.now() - t0) / 5);
  const k = Math.max(5, Math.ceil(120 / per));
  const all: number[] = [];
  for (let b = 0; b < batches; b++) {
    t0 = performance.now();
    for (let i = 0; i < k; i++) sim.step();
    all.push((performance.now() - t0) / k);
  }
  return { median: median(all), all };
}

export async function run(ctx: Context): Promise<Outcome> {
  const sizes = ctx.quick ? [1000, 10000] : [1000, 3000, 10000, 30000, 100000];
  const batches = ctx.quick ? 3 : 7;
  const points: PerfPoint[] = [];
  const record = (scenario: string, sim: Simulation): void => {
    const n = sim.vehicleCount;
    const t = timeSteps(sim, batches);
    points.push({ scenario, vehicles: n, msPerStep: t.median, batchesMs: t.all });
    ctx.log(`  ${scenario.padEnd(34)} N ${String(n).padStart(6)}  ${fmt(t.median, 3)} ms/step  ${fmt(n / t.median / 1000, 1)} M vehicle-updates/s`);
  };
  for (const n of sizes) {
    const r = ringRoad({ length: (n / 25) * 1000, densityPerKm: 25, seed: 1, jitter: 1, recordTrips: false });
    record("ring, 1 lane, IDM", r.sim);
  }
  for (const n of sizes) {
    const r = ringRoad({ length: (n / 3 / 20) * 1000, lanes: 3, densityPerKm: 20, seed: 1, mix: carTruckMix(), recordTrips: false });
    record("ring, 3 lanes, IDM + MOBIL", r.sim);
  }
  for (const size of ctx.quick ? [3] : [3, 10, 20]) {
    const g = signalGrid({ columns: size, rows: size, horizontalInflow: 450, verticalInflow: 450, control: "actuated", seed: 1, recordTrips: false });
    g.sim.run(900);
    record(`grid ${size} x ${size}, actuated signals`, g.sim);
  }

  const kinds = ["ring, 1 lane, IDM", "ring, 3 lanes, IDM + MOBIL"];
  const budget = kinds.map((k) => {
    const pts = points.filter((p) => p.scenario === k);
    const within = pts.filter((p) => p.msPerStep <= FRAME_MS);
    const largest = pts[pts.length - 1] as PerfPoint;
    return {
      scenario: k,
      measuredWithinFrame: within.length ? Math.max(...within.map((p) => p.vehicles)) : 0,
      extrapolated: Math.round((largest.vehicles * FRAME_MS) / largest.msPerStep),
      realTimeVehicles: Math.round((largest.vehicles * 250) / largest.msPerStep),
    };
  });

  const markers = ["dot", "square", "triangle"] as const;
  const series: Series[] = [
    ...kinds.map((k, i): Series => ({
      label: k,
      data: points.filter((p) => p.scenario === k).map((p) => [p.vehicles, p.msPerStep] as const),
      line: { color: i === 0 ? "#111" : ACCENT, width: 1.3, ...(i === 1 ? { dash: "5 3" } : {}) },
      marker: markers[i] ?? "dot",
      color: i === 0 ? "#111" : ACCENT,
    })),
    { label: "grids 3x3 / 10x10 / 20x20, actuated", data: points.filter((p) => p.scenario.startsWith("grid")).map((p) => [p.vehicles, p.msPerStep] as const), line: false, marker: "open-triangle", color: "#111", markerSize: 4 },
  ];
  const minN = Math.min(...points.map((p) => p.vehicles));
  const svg = renderFigure({
    id: "performance",
    width: 900,
    height: 470,
    title: "Simulation cost per step against vehicle count (Node.js, one thread)",
    subtitle: "Median of repeated batches; dt 0.25 s. The dashed line is one 60 Hz frame: below it, one simulation step fits in a frame.",
    panels: [
      {
        x: { label: "Vehicles in the simulation", min: Math.pow(10, Math.floor(Math.log10(minN))), max: 3e5, log: true },
        y: { label: "Wall time per simulation step (ms)", min: 0.001, max: 100, log: true },
        series,
        refLines: [{ axis: "y", value: FRAME_MS, legend: "16.7 ms: one frame at 60 Hz", dash: "6 3", color: "#111" }],
        legend: "top-left",
      },
    ],
    footnote: ["Measured on a shared workstation where other jobs may have been running; an idle machine may be faster."],
  });
  const markdown = [
    "Method: each scenario is built, stepped 20 times, then timed over repeated batches of at least about 120 ms of steps with `performance.now()`; the table gives the median time per step. One thread, no rendering. Rings start at 25 veh/km (1 lane, IDM Treiber et al. 2000) or 20 veh/km/lane (3 lanes, Kesting et al. 2007 car/truck mix with MOBIL); grids are timed after 15 simulated minutes at 450 veh/h per entry.",
    "",
    table(
      ["Scenario", "Vehicles", "ms per step", "Vehicle updates per second", "Steps per 60 Hz frame"],
      points.map((p) => [p.scenario, String(p.vehicles), fmt(p.msPerStep, 3), `${fmt(p.vehicles / p.msPerStep / 1000, 1)} M`, fmt(FRAME_MS / p.msPerStep, 1)]),
    ),
    "",
    table(
      ["Scenario", "Largest measured N with one step ≤ 16.7 ms", "Extrapolated N for one step per frame", "Extrapolated N in real time (4 steps per second)"],
      budget.map((b) => [b.scenario, String(b.measuredWithinFrame), String(b.extrapolated), String(b.realTimeVehicles)]),
    ),
    "",
    "The extrapolated columns assume cost grows linearly with N from the largest measured point; they are estimates, not measurements.",
    "",
    "![Performance](../experiments/results/performance.svg)",
  ].join("\n");
  return { id: "performance", markdown, data: { points, budget }, files: { "performance.svg": svg } };
}
