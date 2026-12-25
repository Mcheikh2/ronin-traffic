/**
 * Signal control: saturation flow and per-stop time loss of the urban IDM driver, an isolated
 * intersection against Webster's delay formula, and a 3 x 3 grid under fixed-time (equal split,
 * 60 s cycle), Webster-timed fixed-time, and fully actuated control.
 */
import {
  FixedTimeController,
  IDM_URBAN,
  Link,
  measureSaturationFlow,
  signalGrid,
  Simulation,
  tripDelay,
  type ActuatedController,
  type GridControl,
  type GridScenario,
  type Vehicle,
} from "../src/index.ts";
import { ACCENT } from "../demo/ramp.ts";
import { type Context, type Outcome, fmt, mean, sd, table } from "./lib/common.ts";
import { renderFigure, type Series } from "./lib/svg.ts";

const CONTROLS: readonly GridControl[] = ["fixed", "webster", "actuated"];
const FIXED_GREENS: readonly [number, number] = [25, 25];

/** One vehicle meets a red light 800 m ahead, waits, and leaves on green. */
function perStopLoss(dt: number): { delay: number; stopped: number; loss: number; decelLoss: number; accelLoss: number } {
  const P = IDM_URBAN;
  const sim = new Simulation({ dt, seed: 1 });
  const approach = sim.addLink(new Link({ id: "approach", length: 800, lanes: 1, end: "connect", geometry: { kind: "line", from: { x: -800, y: 0 }, to: { x: 0, y: 0 } } }));
  const exit = sim.addLink(new Link({ id: "exit", length: 1000, lanes: 1, end: "exit", geometry: { kind: "line", from: { x: 0, y: 0 }, to: { x: 1000, y: 0 } } }));
  approach.connect({ link: exit, lane: 0, offset: 0 });
  // Group 1 (cross street) green first, so group 0 is red until t = 120 s.
  const ctl = new FixedTimeController("stop", [{ groups: [1] }, { groups: [0] }], { greens: [115, 300], amber: 3, allRed: 2, offset: 0 });
  sim.addController(ctl);
  approach.signal = { controller: ctl, group: 0 };
  const veh: Vehicle = sim.addVehicle({ driver: P }, approach, 0, 0, P.v0);
  let stopped = 0;
  let stopAt = NaN;
  let stopX = NaN;
  while (sim.trips.length === 0 && sim.time < 900) {
    sim.step();
    if (veh.v < 0.1 && sim.trips.length === 0) {
      stopped += dt;
      if (Number.isNaN(stopAt)) {
        stopAt = sim.time;
        stopX = veh.x;
      }
    }
  }
  const trip = sim.trips[0];
  if (!trip) throw new Error("the test vehicle did not finish");
  const delay = tripDelay(trip);
  const decelLoss = stopAt - stopX / P.v0;
  return { delay, stopped, loss: delay - stopped, decelLoss, accelLoss: delay - stopped - decelLoss };
}

/** Webster (1958) delay per vehicle for one approach; q in veh/s, s in veh/s. */
function websterDelay(cycle: number, green: number, q: number, s: number): number {
  const lambda = green / cycle;
  const x = q / (lambda * s);
  if (!(x < 1)) return NaN;
  return (cycle * (1 - lambda) ** 2) / (2 * (1 - lambda * x)) + (x * x) / (2 * q * (1 - x)) - 0.65 * Math.cbrt(cycle / (q * q)) * Math.pow(x, 2 + 5 * lambda);
}

interface RunResult {
  readonly throughput: number;
  readonly delay: number;
  readonly stops: number;
  readonly trips: number;
  readonly backlog: number;
  readonly gapOuts: number;
  readonly maxOuts: number;
  readonly violations: number;
  readonly cycle: number;
  /** Vehicles that left the network in the last 10 min of the run (or the last half, if shorter). */
  readonly exitsAtEnd: number;
  /** 1 when none did: the network had locked up. */
  readonly locked: number;
}

function runGrid(grid: GridScenario, warm: number, measure: number): RunResult {
  const sim = grid.sim;
  sim.run(warm);
  const exitedBefore = sim.stats.exited;
  const tail = Math.min(600, measure / 2);
  sim.run(measure - tail);
  const exitedLate = sim.stats.exited;
  sim.run(tail);
  const end = warm + measure;
  const trips = sim.trips.filter((t) => t.departTime >= warm && t.exitTime <= end + 1e-9);
  let gapOuts = 0;
  let maxOuts = 0;
  for (const it of grid.intersections) {
    if (it.controller.kind === "actuated") {
      const ends = (it.controller as ActuatedController).ends;
      gapOuts += ends["gap-out"];
      maxOuts += ends["max-out"];
    }
  }
  const cycles = grid.intersections.map((it) => (it.plan ? it.plan.cycle : NaN)).filter(Number.isFinite);
  return {
    throughput: ((sim.stats.exited - exitedBefore) * 3600) / measure,
    delay: mean(trips.map(tripDelay)),
    stops: mean(trips.map((t) => t.stops)),
    trips: trips.length,
    backlog: sim.vehicleCount + sim.waitingCount,
    gapOuts,
    maxOuts,
    violations: sim.stats.redLightViolations,
    cycle: cycles.length ? mean(cycles) : grid.control === "fixed" ? FIXED_GREENS[0] + FIXED_GREENS[1] + 10 : NaN,
    exitsAtEnd: sim.stats.exited - exitedLate,
    locked: sim.stats.exited - exitedLate === 0 ? 1 : 0,
  };
}

/**
 * Share of green time during which the vehicle at the stop line stands still: green that cannot be
 * used because the street beyond is full (spillback). Sampled once per second.
 */
function blockedGreen(control: GridControl, h: number, v: number, seed: number, s: number, warm: number, measure: number): { green: number; blocked: number; empty: number } {
  const g = signalGrid({ columns: 3, rows: 3, turnShare: 0.2, horizontalInflow: h, verticalInflow: v, control, saturationFlow: s, fixedGreens: FIXED_GREENS, seed, recordTrips: false });
  g.sim.run(warm);
  let green = 0;
  let blocked = 0;
  let empty = 0;
  for (let t = 0; t < measure; t++) {
    g.sim.run(1);
    for (const it of g.intersections) {
      for (const link of it.approaches) {
        const head = link.signal;
        if (!head || head.controller.state(head.group) !== "green") continue;
        green++;
        const lane = link.lanes[0];
        const first = lane ? lane.vehicles[lane.vehicles.length - 1] : undefined;
        if (!first || first.x < link.length - 30) empty++;
        else if (first.v < 0.5) blocked++;
      }
    }
  }
  return { green, blocked: blocked / green, empty: empty / green };
}

interface Agg {
  readonly control: GridControl;
  readonly h: number;
  readonly v: number;
  readonly demand: number;
  readonly runs: RunResult[];
}

const avg = (a: Agg, k: keyof RunResult): number => mean(a.runs.map((r) => r[k]));
const dev = (a: Agg, k: keyof RunResult): number => sd(a.runs.map((r) => r[k]));

export async function run(ctx: Context): Promise<Outcome> {
  const seeds = ctx.quick ? [1, 2] : [1, 2, 3, 4, 5];
  const warm = ctx.quick ? 300 : 600;
  const measure = ctx.quick ? 1200 : 3600;

  // (a) saturation flow and per-stop loss
  const sat = measureSaturationFlow(IDM_URBAN);
  const sat01 = measureSaturationFlow(IDM_URBAN, 25, 5, 20, 0.1);
  const s = Math.round(sat.flowPerHour);
  const startupLoss = (sat.crossings[sat.first - 1] as number) - sat.first * sat.headway;
  const loss = perStopLoss(0.25);
  const loss01 = perStopLoss(0.1);
  ctx.log(`  saturation flow ${fmt(sat.flowPerHour, 0)} veh/h (headway ${fmt(sat.headway, 3)} s); dt 0.1: ${fmt(sat01.flowPerHour, 0)} veh/h`);
  ctx.log(`  per-stop loss ${fmt(loss.loss, 1)} s (decel ${fmt(loss.decelLoss, 1)} s, accel ${fmt(loss.accelLoss, 1)} s); dt 0.1: ${fmt(loss01.loss, 1)} s`);

  // (b) isolated intersection
  const isoDemands: Array<[number, number]> = ctx.quick ? [[300, 300], [600, 600]] : [[300, 300], [450, 150], [500, 300], [450, 450], [600, 300], [600, 600]];
  const iso: Array<Agg & { formula: number; plan: string }> = [];
  for (const [h, v] of isoDemands) {
    for (const control of CONTROLS) {
      const runs: RunResult[] = [];
      let formula = NaN;
      let plan = "";
      for (const seed of seeds) {
        const g = signalGrid({ columns: 1, rows: 1, turnShare: 0, horizontalInflow: h, verticalInflow: v, control, saturationFlow: s, fixedGreens: FIXED_GREENS, seed });
        if (seed === seeds[0]) {
          const it = g.intersections[0];
          if (!it) throw new Error("no intersection");
          const cycle = it.plan ? it.plan.cycle : FIXED_GREENS[0] + FIXED_GREENS[1] + 10;
          const greens = it.plan ? it.plan.greens : [...FIXED_GREENS];
          if (control !== "actuated") {
            const dh = websterDelay(cycle, greens[0] as number, h / 3600, s / 3600);
            const dv = websterDelay(cycle, greens[1] as number, v / 3600, s / 3600);
            formula = (h * dh + v * dv) / (h + v);
            plan = `C ${fmt(cycle, 1)} s, greens ${fmt(greens[0] as number, 1)} / ${fmt(greens[1] as number, 1)} s`;
          } else {
            plan = "min 5, max 40, passage 2 s";
          }
        }
        runs.push(runGrid(g, warm, measure));
      }
      const a = { control, h, v, demand: h + v, runs, formula, plan };
      iso.push(a);
      ctx.log(`  isolated ${h}/${v} veh/h ${control.padEnd(8)} delay ${fmt(avg(a, "delay"), 1)} s (Webster formula ${fmt(formula, 1)} s), stops ${fmt(avg(a, "stops"), 2)}`);
    }
  }

  // (c) 3 x 3 grid
  const balanced = ctx.quick ? [300, 600] : [150, 300, 450, 600, 750, 900];
  const unbalanced: Array<[number, number]> = ctx.quick ? [[675, 225]] : [[450, 150], [675, 225], [900, 300]];
  const grid: Agg[] = [];
  const demands: Array<[number, number]> = [...balanced.map((q) => [q, q] as [number, number]), ...unbalanced];
  for (const [h, v] of demands) {
    for (const control of CONTROLS) {
      const runs = seeds.map((seed) => runGrid(signalGrid({ columns: 3, rows: 3, turnShare: 0.2, horizontalInflow: h, verticalInflow: v, control, saturationFlow: s, fixedGreens: FIXED_GREENS, seed }), warm, measure));
      const a: Agg = { control, h, v, demand: 3 * h + 3 * v, runs };
      grid.push(a);
      ctx.log(
        `  grid ${h}/${v} veh/h per entry ${control.padEnd(8)} throughput ${fmt(avg(a, "throughput"), 0)} of ${a.demand} veh/h, delay ${fmt(avg(a, "delay"), 1)} s, stops ${fmt(avg(a, "stops"), 2)}, backlog ${fmt(avg(a, "backlog"), 0)}, locked up ${a.runs.filter((r) => r.locked === 1).length}/${a.runs.length}`,
      );
    }
  }

  // (d) where green time goes under the heaviest balanced demand
  const heavy = Math.max(...balanced);
  const blockage = CONTROLS.map((control) => ({ control, ...blockedGreen(control, heavy, heavy, seeds[0] as number, s, warm, ctx.quick ? 600 : 1800) }));
  for (const b of blockage) ctx.log(`  green at ${heavy}/${heavy} ${b.control.padEnd(8)} blocked ${fmt(100 * b.blocked, 1)} %, empty ${fmt(100 * b.empty, 1)} %`);

  // ---------------------------------------------------------------- chart
  const styles: Record<GridControl, Pick<Series, "line" | "marker" | "color">> = {
    fixed: { line: { color: "#111", width: 1.3 }, marker: "dot", color: "#111" },
    webster: { line: { color: "#111", width: 1.3, dash: "5 3" }, marker: "open-square", color: "#111" },
    actuated: { line: { color: ACCENT, width: 1.6 }, marker: "triangle", color: ACCENT },
  };
  const names: Record<GridControl, string> = { fixed: "fixed time, 60 s, equal split", webster: "fixed time, Webster cycle and split", actuated: "actuated (presence detector)" };
  const bal = (c: GridControl): Agg[] => grid.filter((a) => a.control === c && a.h === a.v);
  const mk = (k: keyof RunResult, x: (a: Agg) => number, withLabel: boolean): Series[] =>
    CONTROLS.map((c) => ({
      ...(withLabel ? { label: names[c] } : {}),
      data: bal(c).map((a) => [x(a), avg(a, k)] as const),
      errors: seeds.length > 1 ? bal(c).map((a) => [avg(a, k) - dev(a, k), avg(a, k) + dev(a, k)] as const) : undefined,
      ...styles[c],
    })) as Series[];
  const maxDelay = Math.max(...grid.filter((a) => a.h === a.v).map((a) => avg(a, "delay") + dev(a, "delay")));
  const maxStops = Math.max(...grid.filter((a) => a.h === a.v).map((a) => avg(a, "stops")));
  const maxDemand = Math.max(...balanced) * 6;
  const locked = grid.filter((a) => a.h === a.v && a.runs.some((r) => r.locked === 1));
  const lockNote = locked.length
    ? `Locked up (no vehicle left in the last 10 min): ${locked.map((a) => `${a.control} at ${a.h} veh/h per entry in ${a.runs.filter((r) => r.locked === 1).length} of ${a.runs.length} runs`).join("; ")}. Other runs and controls never locked up.`
    : "No run locked up.";
  const svg = renderFigure({
    id: "signals",
    width: 1200,
    height: 470,
    title: "3 x 3 signal grid: fixed-time against actuated control, balanced demand",
    subtitle: `One-way streets, 200 m blocks, 20 % turning at each intersection, urban IDM driver; saturation flow ${s} veh/h measured in the model; ${seeds.length} seeds, ${measure / 60} min after ${warm / 60} min warm-up.`,
    panels: [
      {
        title: "(a) Mean delay of completed trips",
        x: { label: "Demand per entry (veh/h)", min: 0, max: Math.max(...balanced) * 1.05 },
        y: { label: "Delay (s/veh)", min: 0, max: Math.ceil(maxDelay / 50) * 50 },
        series: mk("delay", (a) => a.h, true),
        legend: "top-left",
      },
      {
        title: "(b) Stops per completed trip",
        x: { label: "Demand per entry (veh/h)", min: 0, max: Math.max(...balanced) * 1.05 },
        y: { label: "Stops per vehicle", min: 0, max: Math.ceil(maxStops + 0.5) },
        series: mk("stops", (a) => a.h, false),
        legend: "none",
      },
      {
        title: "(c) Network throughput",
        x: { label: "Total demand (veh/h)", min: 0, max: maxDemand * 1.05 },
        y: { label: "Vehicles leaving per hour", min: 0, max: maxDemand * 1.05 },
        series: [{ label: "throughput = demand", data: [[0, 0], [maxDemand * 1.05, maxDemand * 1.05]], line: { color: "#9a9a9a", width: 0.8, dash: "3 3" }, marker: "none" }, ...mk("throughput", (a) => a.demand, false)],
        legend: "top-left",
      },
    ],
    footnote: [
      "Points: mean over seeds; bars: one standard deviation. Trips that had not finished at the end are not in (a) and (b); see the 'in network or waiting' column in docs/RESULTS.md.",
      lockNote,
    ],
  });

  // ---------------------------------------------------------------- markdown
  const isoRows = iso.map((a) => [
    `${a.h} / ${a.v}`,
    a.control,
    a.plan,
    fmt(avg(a, "delay"), 1) + (seeds.length > 1 ? ` ± ${fmt(dev(a, "delay"), 1)}` : ""),
    fmt(a.formula, 1),
    fmt(avg(a, "delay") - a.formula, 1),
    fmt(avg(a, "stops"), 2),
    fmt(avg(a, "stops") * loss.loss, 1),
    a.control === "actuated" ? `${fmt(avg(a, "gapOuts"), 0)} / ${fmt(avg(a, "maxOuts"), 0)}` : "",
  ]);
  const gridRows = grid.map((a) => [
    `${a.h} / ${a.v}`,
    String(a.demand),
    a.control,
    a.control === "webster" ? fmt(avg(a, "cycle"), 1) : a.control === "fixed" ? "60" : "",
    fmt(avg(a, "throughput"), 0) + (seeds.length > 1 ? ` ± ${fmt(dev(a, "throughput"), 0)}` : ""),
    fmt(avg(a, "delay"), 1) + (seeds.length > 1 ? ` ± ${fmt(dev(a, "delay"), 1)}` : ""),
    fmt(avg(a, "stops"), 2),
    fmt(avg(a, "backlog"), 0),
    `${a.runs.filter((r) => r.locked === 1).length} of ${a.runs.length}`,
    a.control === "actuated" ? `${fmt(avg(a, "gapOuts"), 0)} / ${fmt(avg(a, "maxOuts"), 0)}` : "",
    fmt(avg(a, "violations"), 0),
  ]);
  const markdown = [
    `Driver: urban IDM preset (v0 50 km/h, T 1.2 s, a 1.2 m/s², b 2 m/s², s0 2 m, δ 4, length 5 m). Signals: amber 3 s, all-red 2 s, so 10 s lost per two-phase cycle. Vehicles approaching amber stop if they can do so at 3 m/s² or less, and keep that decision. Seeds ${seeds.join(", ")}; ${warm / 60} min warm-up, ${measure / 60} min measured. Delay = exit time − arrival time at the network edge − free-flow time, so it includes waiting at the entry. Actuated: one presence detector covering the last 30 m of each approach, minimum green 5 s, passage time 2 s, maximum green 40 s, rest in green.`,
    "",
    "**Saturation flow and time lost per stop (measured in the model)**",
    "",
    table(
      ["Measure", "dt 0.25 s", "dt 0.1 s", "Method"],
      [
        ["Saturation flow", `${fmt(sat.flowPerHour, 0)} veh/h`, `${fmt(sat01.flowPerHour, 0)} veh/h`, "standing queue of 25 released at green; mean headway of vehicles 5 to 20 at the stop line"],
        ["Saturation headway", `${fmt(sat.headway, 3)} s`, `${fmt(sat01.headway, 3)} s`, "as above"],
        ["Start-up lost time", `${fmt(startupLoss, 2)} s`, "", "crossing time of vehicle 5 minus 5 saturation headways"],
        ["Time lost per stop (decelerate + accelerate)", `${fmt(loss.loss, 1)} s`, `${fmt(loss01.loss, 1)} s`, "one vehicle meets a red light: trip delay minus time standing"],
        ["of which braking", `${fmt(loss.decelLoss, 1)} s`, `${fmt(loss01.decelLoss, 1)} s`, "arrival at standstill minus free-flow time to that point"],
        ["of which accelerating", `${fmt(loss.accelLoss, 1)} s`, `${fmt(loss01.accelLoss, 1)} s`, "remainder"],
      ],
      ["l", "r", "r", "l"],
    ),
    "",
    "**Isolated intersection against Webster's delay formula** (two one-way approaches, no turns)",
    "",
    table(["Demand E / S (veh/h)", "Control", "Timing", "Simulated delay (s)", "Webster formula (s)", "Difference (s)", "Stops per vehicle", "Stops × loss per stop (s)", "Gap-outs / max-outs"], isoRows),
    "",
    "**3 x 3 grid** (demand per entry for the east-west / north-south streets; 3 entries each)",
    "",
    table(["Demand per entry (veh/h)", "Total demand (veh/h)", "Control", "Cycle (s)", "Throughput (veh/h)", "Delay (s/veh)", "Stops", "In network or waiting at end", "Runs locked up", "Gap-outs / max-outs", "Red-light runs"], gridRows),
    "",
    `A run counts as locked up when no vehicle left the network during its last ${Math.min(600, measure / 2) / 60} min: queues had filled the links around a block and every vehicle in them was waiting for another. Per-run throughputs are in \`experiments/results/signals.json\`.`,
    "",
    `**Where green time goes at ${heavy} / ${heavy} veh/h per entry** (seed ${seeds[0]}, ${ctx.quick ? 10 : 30} min after the warm-up, sampled every second over all 18 approaches)`,
    "",
    table(
      ["Control", "Green approach-seconds", "Share with the stop-line vehicle standing (blocked by the queue beyond)", "Share with no vehicle within 30 m of the stop line"],
      blockage.map((b) => [b.control, String(b.green), `${fmt(100 * b.blocked, 1)} %`, `${fmt(100 * b.empty, 1)} %`]),
      ["l", "r", "r", "r"],
    ),
    "",
    "![Signal control comparison](../experiments/results/signals.svg)",
  ].join("\n");
  return {
    id: "signals",
    markdown,
    data: { seeds, warm, measure, blockage, saturation: { dt025: sat, dt01: sat01, startupLoss }, perStopLoss: { dt025: loss, dt01: loss01 }, isolated: iso, grid },
    files: { "signals.svg": svg },
  };
}
