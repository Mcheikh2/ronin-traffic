/**
 * Browser demo: builds a scenario from the parameter panel, steps the simulation in real time
 * (times a speed factor), and draws the plan view, two live charts and a table of measurements.
 * All state that matters can be put in the URL, so a view can be reproduced exactly.
 */
import { equilibriumCapacity, equilibriumDiagram, jamDensity, type DriverParams, type Vehicle } from "../src/index.ts";
import { CumulativeChart, drawLegend, FlowDensityChart, SignalTimingChart, SpaceTimeChart, type FdPoint } from "./charts.ts";
import { PlanView } from "./plan.ts";
import { applyPreset, buildView, DEFAULTS, LiveParams, type ScenarioKind, type Settings, type View } from "./views.ts";

// ------------------------------------------------------------------ parameter schema

type Group = "scenario" | "driver" | "lanes" | "run";

interface Field {
  readonly key: keyof Settings;
  readonly label: string;
  readonly symbol?: string;
  readonly unit?: string;
  readonly min?: number;
  readonly max?: number;
  readonly step?: number;
  readonly digits?: number;
  readonly options?: ReadonlyArray<readonly [string, string]>;
  readonly scenarios?: readonly ScenarioKind[];
  readonly rebuild: boolean;
  readonly group: Group;
  readonly url: string;
}

const FIELDS: readonly Field[] = [
  { key: "ringDensity", label: "Density", unit: "veh/km/lane", min: 5, max: 140, step: 1, digits: 0, scenarios: ["ring"], rebuild: true, group: "scenario", url: "density" },
  { key: "ringLength", label: "Circumference", unit: "m", min: 300, max: 6000, step: 100, digits: 0, scenarios: ["ring"], rebuild: true, group: "scenario", url: "length" },
  { key: "ringLanes", label: "Lanes", min: 1, max: 3, step: 1, digits: 0, scenarios: ["ring"], rebuild: true, group: "scenario", url: "lanes" },
  {
    key: "ringMix",
    label: "Vehicles",
    options: [
      ["identical", "identical cars (Treiber 2000)"],
      ["mixed", "cars + 20 % trucks (Kesting 2007)"],
    ],
    scenarios: ["ring"],
    rebuild: true,
    group: "scenario",
    url: "mix",
  },
  { key: "ringDisturbance", label: "Initial disturbance", unit: "m/s", min: 0, max: 5, step: 0.1, digits: 1, scenarios: ["ring"], rebuild: true, group: "scenario", url: "disturbance" },
  { key: "mainInflow", label: "Main-road demand", unit: "veh/h", min: 0, max: 4400, step: 100, digits: 0, scenarios: ["onramp"], rebuild: false, group: "scenario", url: "main" },
  { key: "rampInflow", label: "Ramp demand", unit: "veh/h", min: 0, max: 1500, step: 50, digits: 0, scenarios: ["onramp"], rebuild: false, group: "scenario", url: "ramp" },
  {
    key: "gridControl",
    label: "Signal control",
    options: [
      ["fixed", "fixed-time, 60 s, equal split"],
      ["webster", "fixed-time, Webster timing"],
      ["actuated", "actuated, presence detectors"],
    ],
    scenarios: ["grid"],
    rebuild: true,
    group: "scenario",
    url: "control",
  },
  { key: "gridDemandH", label: "Demand, east-west", unit: "veh/h/entry", min: 0, max: 1000, step: 25, digits: 0, scenarios: ["grid"], rebuild: false, group: "scenario", url: "ew" },
  { key: "gridDemandV", label: "Demand, north-south", unit: "veh/h/entry", min: 0, max: 1000, step: 25, digits: 0, scenarios: ["grid"], rebuild: false, group: "scenario", url: "ns" },
  { key: "gridTurn", label: "Turning share", min: 0, max: 0.5, step: 0.05, digits: 2, scenarios: ["grid"], rebuild: true, group: "scenario", url: "turn" },
  { key: "gridSize", label: "Junctions per side", min: 2, max: 6, step: 1, digits: 0, scenarios: ["grid"], rebuild: true, group: "scenario", url: "size" },
  { key: "v0", label: "Desired speed", symbol: "v0", unit: "km/h", min: 20, max: 160, step: 1, digits: 0, rebuild: false, group: "driver", url: "v0" },
  { key: "T", label: "Time gap", symbol: "T", unit: "s", min: 0.5, max: 3, step: 0.05, digits: 2, rebuild: false, group: "driver", url: "T" },
  { key: "a", label: "Maximum acceleration", symbol: "a", unit: "m/s²", min: 0.2, max: 3, step: 0.01, digits: 2, rebuild: false, group: "driver", url: "a" },
  { key: "b", label: "Comfortable deceleration", symbol: "b", unit: "m/s²", min: 0.5, max: 4, step: 0.01, digits: 2, rebuild: false, group: "driver", url: "b" },
  { key: "s0", label: "Minimum gap", symbol: "s0", unit: "m", min: 0.5, max: 6, step: 0.1, digits: 1, rebuild: false, group: "driver", url: "s0" },
  { key: "delta", label: "Acceleration exponent", symbol: "δ", min: 1, max: 8, step: 1, digits: 0, rebuild: false, group: "driver", url: "delta" },
  { key: "politeness", label: "Politeness", symbol: "p", min: 0, max: 1, step: 0.05, digits: 2, rebuild: false, group: "lanes", url: "p" },
  { key: "threshold", label: "Changing threshold", symbol: "Δa", unit: "m/s²", min: 0, max: 1, step: 0.05, digits: 2, rebuild: false, group: "lanes", url: "dath" },
  { key: "bSafe", label: "Safe braking limit", symbol: "b_safe", unit: "m/s²", min: 1, max: 9, step: 0.5, digits: 1, rebuild: false, group: "lanes", url: "bsafe" },
  { key: "seed", label: "Random seed", min: 1, max: 99999, step: 1, digits: 0, rebuild: true, group: "run", url: "seed" },
];

const GROUP_TITLES: Record<Group, string> = {
  scenario: "Scenario",
  driver: "Car following (IDM)",
  lanes: "Lane changing (MOBIL)",
  run: "Run",
};

const SPEEDS = [1, 5, 20, 60, 200] as const;

// ------------------------------------------------------------------ state

const settings: Settings = { ...DEFAULTS };
let speed = 60;
let running = true;
let view: View;
const live = new LiveParams();

function el<T extends HTMLElement>(id: string): T {
  const e = document.getElementById(id);
  if (!e) throw new Error(`missing element #${id}`);
  return e as T;
}

const planCanvas = el<HTMLCanvasElement>("plan");
const fig2Canvas = el<HTMLCanvasElement>("fig2");
const fig3Canvas = el<HTMLCanvasElement>("fig3");
const plan = new PlanView(planCanvas);
const spaceTime = new SpaceTimeChart(fig2Canvas);
const timing = new SignalTimingChart(fig2Canvas);
const fd = new FlowDensityChart(fig3Canvas);
const cumulative = new CumulativeChart(fig3Canvas);

// ------------------------------------------------------------------ URL <-> settings

function clampField(f: Field, raw: string): string | number | null {
  if (f.options) return f.options.some(([v]) => v === raw) ? raw : null;
  const n = Number(raw);
  if (!Number.isFinite(n)) return null;
  const min = f.min ?? -Infinity;
  const max = f.max ?? Infinity;
  // Fields with whole-number steps (lanes, junctions, seed, ...) take whole numbers only: the
  // network builders refuse 1.5 lanes, and the panel would show the rounded value anyway.
  const v = f.step !== undefined && Number.isInteger(f.step) ? Math.round(n) : n;
  return Math.min(max, Math.max(min, v));
}

function readUrl(): { t: number; paused: boolean } {
  const q = new URLSearchParams(location.search);
  const sc = q.get("scenario");
  if (sc === "ring" || sc === "onramp" || sc === "grid") settings.scenario = sc;
  const mix = q.get("mix");
  if (mix === "identical" || mix === "mixed") settings.ringMix = mix;
  applyPreset(settings);
  for (const f of FIELDS) {
    const raw = q.get(f.url);
    if (raw === null) continue;
    const v = clampField(f, raw);
    if (v !== null) (settings as unknown as Record<string, unknown>)[f.key] = v;
  }
  const sp = Number(q.get("speed"));
  if ((SPEEDS as readonly number[]).includes(sp)) speed = sp;
  const t = Number(q.get("t") ?? 0);
  return { t: Number.isFinite(t) ? Math.min(Math.max(0, t), 4 * 3600) : 0, paused: q.get("paused") === "1" };
}

function writeUrl(): void {
  const q = new URLSearchParams();
  q.set("scenario", settings.scenario);
  for (const f of FIELDS) {
    if (f.scenarios && !f.scenarios.includes(settings.scenario)) continue;
    if (f.group === "lanes" && !lanesRelevant()) continue;
    q.set(f.url, String(settings[f.key]));
  }
  q.set("speed", String(speed));
  history.replaceState(null, "", `${location.pathname}?${q.toString()}`);
}

function lanesRelevant(): boolean {
  return settings.scenario === "onramp" || (settings.scenario === "ring" && settings.ringLanes > 1);
}

// ------------------------------------------------------------------ parameter panel

const panel = el<HTMLElement>("params");
const outputs = new Map<keyof Settings, HTMLOutputElement>();
const inputs = new Map<keyof Settings, HTMLInputElement | HTMLSelectElement>();

function format(f: Field, v: unknown): string {
  return typeof v === "number" ? v.toFixed(f.digits ?? 2) : String(v);
}

function buildPanel(): void {
  panel.replaceChildren();
  outputs.clear();
  inputs.clear();
  for (const group of ["scenario", "driver", "lanes", "run"] as const) {
    if (group === "lanes" && !lanesRelevant()) continue;
    const fields = FIELDS.filter((f) => f.group === group && (!f.scenarios || f.scenarios.includes(settings.scenario)));
    if (fields.length === 0) continue;
    const section = document.createElement("section");
    const h = document.createElement("h3");
    h.textContent = GROUP_TITLES[group];
    section.append(h);
    for (const f of fields) {
      const row = document.createElement("div");
      row.className = "param";
      const id = `p-${String(f.key)}`;
      const label = document.createElement("label");
      label.htmlFor = id;
      label.textContent = f.label;
      if (f.symbol) {
        const sym = document.createElement("span");
        sym.className = "sym";
        sym.textContent = f.symbol;
        label.append(" ", sym);
      }
      row.append(label);
      if (f.options) {
        const sel = document.createElement("select");
        sel.id = id;
        for (const [value, text] of f.options) {
          const o = document.createElement("option");
          o.value = value;
          o.textContent = text;
          sel.append(o);
        }
        sel.value = String(settings[f.key]);
        sel.addEventListener("change", () => onChange(f, sel.value));
        row.classList.add("select");
        row.append(sel);
        inputs.set(f.key, sel);
      } else {
        const out = document.createElement("output");
        out.htmlFor.add(id);
        out.textContent = format(f, settings[f.key]) + (f.unit ? ` ${f.unit}` : "");
        row.append(out);
        const input = document.createElement("input");
        input.id = id;
        input.type = f.key === "seed" ? "number" : "range";
        input.min = String(f.min);
        input.max = String(f.max);
        input.step = String(f.step);
        input.value = String(settings[f.key]);
        input.addEventListener("input", () => {
          out.textContent = format(f, Number(input.value)) + (f.unit ? ` ${f.unit}` : "");
          if (!f.rebuild) onChange(f, input.value);
        });
        input.addEventListener("change", () => {
          if (f.rebuild) onChange(f, input.value);
        });
        row.append(input);
        outputs.set(f.key, out);
        inputs.set(f.key, input);
      }
      section.append(row);
    }
    panel.append(section);
  }
  const reset = document.createElement("button");
  reset.type = "button";
  reset.className = "quiet";
  reset.textContent = "Restore published parameters";
  reset.title = "Set the car-following and lane-changing parameters back to the values this scenario takes from the cited papers.";
  reset.addEventListener("click", () => {
    applyPreset(settings);
    settings.politeness = DEFAULTS.politeness;
    settings.threshold = DEFAULTS.threshold;
    settings.bSafe = DEFAULTS.bSafe;
    rebuild();
    buildPanel(); // the sliders and readouts show the restored values
    writeUrl();
  });
  panel.append(reset);
}

function onChange(f: Field, raw: string): void {
  const v = clampField(f, raw);
  if (v === null) return;
  (settings as unknown as Record<string, unknown>)[f.key] = v;
  if (f.key === "ringLanes" || f.key === "ringMix") {
    if (f.key === "ringMix") applyPreset(settings);
    rebuild();
    buildPanel();
  } else if (f.rebuild) {
    rebuild();
  } else if (f.key === "mainInflow" || f.key === "rampInflow" || f.key === "gridDemandH" || f.key === "gridDemandV") {
    applyDemand();
  } else {
    live.bump();
    live.apply(view, settings);
    updateCurve();
  }
  writeUrl();
}

function applyDemand(): void {
  const t = view.sim.time;
  if (view.kind === "onramp") {
    view.sources[0]?.setRate(settings.mainInflow, t);
    view.sources[1]?.setRate(settings.rampInflow, t);
  } else if (view.kind === "grid") {
    for (const src of view.sources) src.setRate(src.id.startsWith("row") ? settings.gridDemandH : settings.gridDemandV, t);
  }
}

// ------------------------------------------------------------------ sampling for the charts

let nextColumn = 0;
let nextFlush = 0;
let nextSignal = 0;
let nextCount = 0;
let sections = { from: 0, len: 250, n: 1, dist: new Float64Array(1), time: new Float64Array(1) };
let columnX = new Float64Array(0);
let columnV = new Float64Array(0);
let columnId = new Int32Array(0);
const laneChangeTimes: number[] = [];
let stepMsEma = NaN;

function currentDriver(): DriverParams {
  return { ...view.preset, v0: settings.v0 / 3.6, T: settings.T, a: settings.a, b: settings.b, s0: settings.s0, delta: settings.delta };
}

function updateCurve(): void {
  if (view.kind === "grid") return;
  const d = currentDriver();
  const jam = jamDensity(d) * 1000;
  const ks = Array.from({ length: 200 }, (_, i) => (jam * i) / 199);
  fd.setCurve(equilibriumDiagram(d, ks).map((p) => [p.densityPerKm, p.flowPerHour] as [number, number]));
}

function resetSampling(): void {
  nextColumn = 0;
  nextFlush = 0;
  nextSignal = 0;
  nextCount = 0;
  laneChangeTimes.length = 0;
  stepMsEma = NaN;
  view.sim.onLaneChange = (e) => laneChangeTimes.push(e.time);
  if (view.kind === "grid") {
    const labels: string[] = [];
    for (const it of timingJunctions(view)) {
      labels.push(`J${it.row + 1}.${it.column + 1} E-W`, `J${it.row + 1}.${it.column + 1} N-S`);
    }
    timing.reset(labels);
    cumulative.reset();
  } else {
    const link = view.mainLink;
    const to = view.kind === "onramp" ? 2600 : link.length;
    const len = view.kind === "onramp" ? 325 : Math.max(100, link.length / Math.max(4, Math.round(link.length / 250)));
    const n = Math.max(1, Math.round(to / len));
    sections = { from: 0, len: to / n, n, dist: new Float64Array(n), time: new Float64Array(n) };
    spaceTime.reset(link.length, view.kind === "ring" ? 2 : 3, view.speedScale);
    const d = currentDriver();
    const cap = equilibriumCapacity(d).flowPerHour;
    fd.reset(Math.ceil((jamDensity(d) * 1000 * 1.05) / 10) * 10, Math.max(2000, Math.ceil((cap * 1.2) / 200) * 200), view.speedScale);
    updateCurve();
  }
}

/** Junctions shown in the signal timing chart: the top row, west to east, at most four. */
function timingJunctions(v: View): View["intersections"] {
  return v.intersections.filter((it) => it.row === 0).slice(0, 4);
}

function afterStep(dt: number): void {
  const sim = view.sim;
  const t = sim.time;
  if (view.kind === "grid") {
    if (t >= nextSignal) {
      nextSignal += 1;
      const its = timingJunctions(view);
      const states = new Uint8Array(its.length * 2);
      its.forEach((it, i) => {
        it.approaches.forEach((link, k) => {
          const head = link.signal;
          const s = head ? head.controller.state(head.group) : "red";
          states[2 * i + k] = s === "green" ? 2 : s === "amber" ? 1 : 0;
        });
      });
      timing.push(t, states);
    }
    if (t >= nextCount) {
      nextCount += 5;
      let arrived = 0;
      for (const src of view.sources) arrived += src.generated;
      cumulative.push(t, arrived, sim.stats.exited);
    }
    return;
  }
  // Edie's generalised flow and density on road sections.
  const link = view.mainLink;
  for (const li of view.countedLanes) {
    const lane = link.lanes[li];
    if (!lane) continue;
    for (const veh of lane.vehicles) {
      const k = Math.floor((veh.x - sections.from) / sections.len);
      if (k < 0 || k >= sections.n) continue;
      sections.dist[k] = (sections.dist[k] as number) + veh.v * dt;
      sections.time[k] = (sections.time[k] as number) + dt;
    }
  }
  const flushEvery = view.kind === "ring" ? 30 : 60;
  if (t >= nextFlush + flushEvery) {
    const lanes = view.countedLanes.length;
    const area = sections.len * (t - nextFlush) * lanes;
    const pts: FdPoint[] = [];
    for (let k = 0; k < sections.n; k++) {
      const time = sections.time[k] as number;
      if (time <= 0) continue;
      const dist = sections.dist[k] as number;
      pts.push({ rho: (time / area) * 1000, q: (dist / area) * 3600, v: dist / time });
    }
    fd.add(pts);
    sections.dist.fill(0);
    sections.time.fill(0);
    nextFlush = t;
  }
  if (t >= nextColumn) {
    nextColumn += view.kind === "ring" ? 2 : 3;
    const all: Vehicle[] = [];
    for (const li of view.countedLanes) for (const veh of link.lanes[li]?.vehicles ?? []) all.push(veh);
    if (view.countedLanes.length > 1) all.sort((p, q) => p.x - q.x);
    const n = all.length;
    if (columnX.length < n) {
      columnX = new Float64Array(n * 2);
      columnV = new Float64Array(n * 2);
      columnId = new Int32Array(n * 2);
    }
    all.forEach((veh, i) => {
      columnX[i] = veh.x;
      columnV[i] = veh.v;
      columnId[i] = veh.id;
    });
    spaceTime.push(t, columnX, columnV, columnId, n, view.kind === "ring");
  }
}

function advance(steps: number): void {
  const sim = view.sim;
  let spent = 0;
  for (let i = 0; i < steps; i++) {
    live.apply(view, settings);
    const t0 = performance.now();
    sim.step();
    spent += performance.now() - t0;
    afterStep(sim.dt);
  }
  if (steps > 0) {
    const ms = spent / steps;
    stepMsEma = Number.isNaN(stepMsEma) ? ms : 0.9 * stepMsEma + 0.1 * ms;
  }
}

// ------------------------------------------------------------------ building and drawing

const caption1 = el<HTMLElement>("caption-plan");
const fig2Title = el<HTMLElement>("fig2-title");
const fig3Title = el<HTMLElement>("fig3-title");
const caption2 = el<HTMLElement>("caption-2");
const caption3 = el<HTMLElement>("caption-3");
const brakeButton = el<HTMLButtonElement>("brake");

/** Rebuild the view from the settings; false (and a message in the caption) when that fails. */
function rebuild(): boolean {
  let next: View;
  try {
    next = buildView(settings);
  } catch (err) {
    caption1.textContent = `Could not build this scenario: ${err instanceof Error ? err.message : String(err)}.`;
    return false;
  }
  view = next;
  live.reset(view, settings);
  planCanvas.classList.toggle("short", view.kind === "onramp");
  plan.layout(view);
  resetSampling();
  drawLegend(el<HTMLCanvasElement>("legend"), Math.round(view.speedScale * 3.6));
  el<HTMLElement>("meta-seed").textContent = String(settings.seed);
  caption1.textContent = view.caption + " Each tick is one vehicle, shaded by its speed; lanes are drawn wider than to scale.";
  el<HTMLElement>("legend-note").textContent = view.kind === "ring" && settings.ringMix === "identical" ? "dark: slow or stopped; light: fast." : "dark: slow or stopped; light: fast. Thick ticks: trucks.";
  if (view.kind === "grid") {
    fig2Title.textContent = "Signal timing";
    caption2.textContent = "Top row of junctions, west to east: green (black) and amber (grey) over the last three minutes; blank is red. Offsets are all zero, so the junctions are not coordinated.";
    fig3Title.textContent = "Cumulative arrivals and departures";
    caption3.textContent = "Vehicles counted at the entries and exits. The vertical gap is the number inside the network, the horizontal gap the time spent inside.";
  } else {
    fig2Title.textContent = "Time-space diagram";
    caption2.textContent =
      view.kind === "ring"
        ? "Speed along the ring every 2 s (shade) and every tenth vehicle's path (lines). Dark bands are stop-and-go waves; they travel backwards."
        : "Speed along the main road every 3 s and every tenth vehicle's path. The merge is at 2.6 to 2.9 km; congestion spreads upstream from it.";
    fig3Title.textContent = "Flow against density";
    caption3.textContent =
      view.kind === "ring"
        ? "Dots: 250 m sections over 30 s (Edie's definitions), fading with age. Line: equilibrium flow for the current parameters. Square: ring average."
        : "Dots: 325 m sections upstream of the merge over 60 s, per lane. Line: equilibrium flow for cars with the current parameters.";
  }
  brakeButton.hidden = view.kind === "grid";
  setTabs();
  return true;
}

function setTabs(): void {
  for (const b of document.querySelectorAll<HTMLButtonElement>("[data-scenario]")) {
    const on = b.dataset["scenario"] === settings.scenario;
    b.setAttribute("aria-selected", String(on));
    b.tabIndex = on ? 0 : -1;
  }
}

function hms(t: number): string {
  const s = Math.floor(t);
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}:${String(s % 60).padStart(2, "0")}`;
}

const tableBody = el<HTMLTableSectionElement>("measure-body");

function measurements(): Array<[string, string]> {
  const sim = view.sim;
  const rows: Array<[string, string]> = [];
  const vs: number[] = [];
  for (const v of sim.vehicles()) vs.push(v.v);
  const n = vs.length;
  const meanV = n ? vs.reduce((a, b) => a + b, 0) / n : 0;
  rows.push(["Simulated time", hms(sim.time)]);
  rows.push(["Vehicles on the road", String(n)]);
  if (view.kind !== "ring") rows.push(["Waiting at the entries", String(sim.waitingCount)]);
  rows.push(["Mean speed", `${(meanV * 3.6).toFixed(1)} km/h`]);
  if (view.kind === "ring") {
    const lanes = view.mainLink.lanes.length;
    const rho = (n / (view.mainLink.length * lanes)) * 1000;
    rows.push(["Density", `${rho.toFixed(1)} veh/km/lane`]);
    rows.push(["Flow, ring average", `${(rho * meanV * 3.6).toFixed(0)} veh/h/lane`]);
    fd.setAverage({ rho, q: rho * meanV * 3.6, v: meanV });
    const stopped = vs.filter((v) => v < 1).length;
    rows.push(["Vehicles below 1 m/s", `${stopped} (${n ? ((100 * stopped) / n).toFixed(0) : 0} %)`]);
  } else if (view.kind === "onramp") {
    const det = sim.detectors.find((d) => d.id === "downstream");
    rows.push(["Flow at 3.9 km, since start", det ? `${det.flowPerHour(sim.time).toFixed(0)} veh/h` : "n/a"]);
  } else {
    const trips = sim.trips;
    const recent = trips.slice(-200);
    const delay = recent.length ? recent.reduce((a, t) => a + (t.exitTime - t.departTime - t.freeFlowTime), 0) / recent.length : NaN;
    const stops = recent.length ? recent.reduce((a, t) => a + t.stops, 0) / recent.length : NaN;
    rows.push(["Trips completed", String(trips.length)]);
    rows.push(["Last 200 trips: delay; stops", recent.length ? `${delay.toFixed(1)} s; ${stops.toFixed(2)}` : "none yet"]);
    if (settings.gridControl === "actuated") {
      let gap = 0;
      let max = 0;
      for (const it of view.intersections) {
        const ends = (it.controller as unknown as { ends?: Record<string, number> }).ends;
        gap += ends?.["gap-out"] ?? 0;
        max += ends?.["max-out"] ?? 0;
      }
      rows.push(["Greens ended: gap-out / max-out", `${gap} / ${max}`]);
    }
  }
  if (view.kind !== "grid" && (view.kind === "onramp" || settings.ringLanes > 1)) {
    const horizon = 300;
    while (laneChangeTimes.length && (laneChangeTimes[0] as number) < sim.time - horizon) laneChangeTimes.shift();
    const span = Math.min(horizon, sim.time);
    const km = view.mainLink.length / 1000;
    rows.push(["Lane changes, last 5 min", span > 0 ? `${((laneChangeTimes.length / km) * (3600 / span)).toFixed(0)} /(km h)` : "n/a"]);
  }
  const budget = Number.isFinite(stepMsEma) && stepMsEma > 0 ? Math.floor(16.7 / stepMsEma) : NaN;
  rows.push(["Cost of one step", Number.isFinite(stepMsEma) ? `${stepMsEma.toFixed(3)} ms (${Number.isFinite(budget) ? budget.toLocaleString("en-US") : "n/a"} fit a 60 Hz frame)` : "n/a"]);
  rows.push([`State hash, step ${Math.round(sim.time / sim.dt)}`, sim.stateHash()]);
  return rows;
}

function renderTable(): void {
  const rows = measurements();
  tableBody.replaceChildren(
    ...rows.map(([k, v]) => {
      const tr = document.createElement("tr");
      const th = document.createElement("th");
      th.scope = "row";
      th.textContent = k;
      const td = document.createElement("td");
      td.textContent = v;
      tr.append(th, td);
      return tr;
    }),
  );
  el<HTMLElement>("meta-time").textContent = hms(view.sim.time);
}

function drawAll(): void {
  plan.draw(view);
  if (view.kind === "grid") {
    timing.resize();
    cumulative.resize();
    timing.draw();
    cumulative.draw();
  } else {
    spaceTime.draw();
    fd.draw();
  }
}

// ------------------------------------------------------------------ controls and loop

const playButton = el<HTMLButtonElement>("play");
const speedSelect = el<HTMLSelectElement>("speed");

function setRunning(on: boolean): void {
  running = on;
  playButton.textContent = on ? "Pause" : "Run";
  playButton.setAttribute("aria-pressed", String(!on));
}

for (const s of SPEEDS) {
  const o = document.createElement("option");
  o.value = String(s);
  o.textContent = `${s} x real time`;
  speedSelect.append(o);
}

playButton.addEventListener("click", () => setRunning(!running));
el<HTMLButtonElement>("step").addEventListener("click", () => {
  setRunning(false);
  advance(1);
  drawAll();
  renderTable();
});
el<HTMLButtonElement>("reset").addEventListener("click", () => {
  rebuild();
  drawAll();
  renderTable();
});
brakeButton.addEventListener("click", () => {
  const link = view.mainLink;
  const target = view.kind === "ring" ? link.length / 2 : 1500;
  const lane = link.lanes[view.kind === "onramp" ? 1 : 0];
  if (!lane || lane.vehicles.length === 0) return;
  let best: Vehicle = lane.vehicles[0] as Vehicle;
  for (const v of lane.vehicles) if (Math.abs(v.x - target) < Math.abs(best.x - target)) best = v;
  view.sim.brake(best, 6, 4);
});
speedSelect.addEventListener("change", () => {
  speed = Number(speedSelect.value);
  writeUrl();
});
for (const b of document.querySelectorAll<HTMLButtonElement>("[data-scenario]")) {
  b.addEventListener("click", () => {
    const sc = b.dataset["scenario"];
    if (sc !== "ring" && sc !== "onramp" && sc !== "grid") return;
    if (sc === settings.scenario) return;
    settings.scenario = sc;
    applyPreset(settings);
    rebuild();
    buildPanel();
    writeUrl();
  });
}
window.addEventListener("keydown", (e) => {
  const target = e.target as HTMLElement | null;
  if (target && (target.tagName === "INPUT" || target.tagName === "SELECT")) return;
  if (e.key === " ") {
    e.preventDefault();
    setRunning(!running);
  } else if (e.key === ".") {
    setRunning(false);
    advance(1);
  } else if (e.key === "r") {
    rebuild();
  }
});
window.addEventListener("resize", () => {
  plan.layout(view);
  if (spaceTime.resize() || fd.resize()) resetSampling();
});

let last = performance.now();
let carry = 0;
let lastTable = 0;
function frame(now: number): void {
  const wall = Math.min(0.1, (now - last) / 1000);
  last = now;
  if (running) {
    carry += wall * speed;
    const dt = view.sim.dt;
    let steps = Math.floor(carry / dt);
    carry -= steps * dt;
    if (steps > 800) {
      steps = 800;
      carry = 0;
    }
    advance(steps);
  }
  drawAll();
  if (now - lastTable > 300) {
    lastTable = now;
    renderTable();
  }
  requestAnimationFrame(frame);
}

async function start(): Promise<void> {
  const { t, paused } = readUrl();
  speedSelect.value = String(speed);
  await document.fonts.ready;
  if (!rebuild()) {
    // The address asks for a network that cannot be built (for example a short, dense ring whose
    // random truck share leaves no room between vehicles). Without a first view nothing can run,
    // so start from this scenario's defaults and keep the reason in the caption.
    const reason = caption1.textContent ?? "";
    Object.assign(settings, { ...DEFAULTS, scenario: settings.scenario });
    applyPreset(settings);
    if (!rebuild()) throw new Error(`the default ${settings.scenario} scenario could not be built either`);
    caption1.textContent = `${reason} The page shows this scenario's default settings instead. ${caption1.textContent ?? ""}`;
  }
  buildPanel();
  writeUrl();
  if (t > 0) advance(Math.round(t / view.sim.dt));
  setRunning(!paused);
  drawAll();
  renderTable();
  document.body.dataset["ready"] = "1";
  requestAnimationFrame((n) => {
    last = n;
    frame(n);
  });
}

void start();

