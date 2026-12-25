/**
 * Builds the three demo scenarios from the settings shown in the parameter panel and describes
 * what the figures need from each (which link the diagrams sample, the speed scale, captions).
 */
import {
  carTruckMix,
  IDM_KESTING_2007_CAR,
  IDM_KESTING_2007_TRUCK,
  IDM_TREIBER_2000,
  IDM_URBAN,
  onRampMerge,
  ringRoad,
  signalGrid,
  uniformMix,
  type DriverParams,
  type GridControl,
  type Intersection,
  type LaneChangeParams,
  type Link,
  type Simulation,
  type Source,
  type Vehicle,
} from "../src/index.ts";

export type ScenarioKind = "ring" | "onramp" | "grid";

export interface Settings {
  scenario: ScenarioKind;
  seed: number;
  ringLength: number;
  ringLanes: number;
  ringDensity: number;
  ringMix: "identical" | "mixed";
  ringDisturbance: number;
  mainInflow: number;
  rampInflow: number;
  gridSize: number;
  gridDemandH: number;
  gridDemandV: number;
  gridTurn: number;
  gridControl: GridControl;
  /** Driver parameters shown in the panel (v0 in km/h). */
  v0: number;
  T: number;
  a: number;
  b: number;
  s0: number;
  delta: number;
  politeness: number;
  threshold: number;
  bSafe: number;
}

export const DEFAULTS: Settings = {
  scenario: "ring",
  seed: 1,
  ringLength: 2000,
  ringLanes: 1,
  ringDensity: 35,
  ringMix: "identical",
  ringDisturbance: 0.5,
  mainInflow: 3000,
  rampInflow: 600,
  gridSize: 3,
  gridDemandH: 450,
  gridDemandV: 300,
  gridTurn: 0.2,
  gridControl: "actuated",
  v0: 120,
  T: 1.6,
  a: 0.73,
  b: 1.67,
  s0: 2,
  delta: 4,
  politeness: 0.25,
  threshold: 0.1,
  bSafe: 4,
};

/** The driver preset each scenario starts from. */
export function presetFor(s: Pick<Settings, "scenario" | "ringMix">): DriverParams {
  if (s.scenario === "grid") return IDM_URBAN;
  if (s.scenario === "onramp" || s.ringMix === "mixed") return IDM_KESTING_2007_CAR;
  return IDM_TREIBER_2000;
}

/** Copy a preset's values into the settings (the panel shows them). */
export function applyPreset(s: Settings): void {
  const p = presetFor(s);
  s.v0 = Math.round(p.v0 * 3.6);
  s.T = p.T;
  s.a = p.a;
  s.b = p.b;
  s.s0 = p.s0;
  s.delta = p.delta;
}

export interface View {
  readonly kind: ScenarioKind;
  readonly sim: Simulation;
  readonly links: readonly Link[];
  /** The link the time-space diagram and the flow-density sections follow. */
  readonly mainLink: Link;
  /** Lanes of mainLink counted for flow and density (excludes an acceleration lane). */
  readonly countedLanes: readonly number[];
  /** Upper end of the colour scale, m/s. */
  readonly speedScale: number;
  readonly sources: readonly Source[];
  readonly intersections: readonly Intersection[];
  readonly preset: DriverParams;
  /** Plan-view windows: the whole network, plus an enlarged part when the network is long. */
  readonly windows: ReadonlyArray<{ readonly label: string; readonly minX: number; readonly maxX: number; readonly minY: number; readonly maxY: number; readonly lanePx?: number }>;
  readonly caption: string;
  readonly perturbed: Vehicle | null;
}

function bounds(links: readonly Link[]): { minX: number; maxX: number; minY: number; maxY: number } {
  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  const add = (x: number, y: number): void => {
    minX = Math.min(minX, x);
    maxX = Math.max(maxX, x);
    minY = Math.min(minY, y);
    maxY = Math.max(maxY, y);
  };
  for (const l of links) {
    const g = l.geometry;
    if (g.kind === "line") {
      add(g.from.x, g.from.y);
      add(g.to.x, g.to.y);
    } else if (g.kind === "arc") {
      add(g.center.x - g.radius, g.center.y - g.radius);
      add(g.center.x + g.radius, g.center.y + g.radius);
    } else {
      for (const p of g.points) add(p.x, p.y);
    }
  }
  return { minX, maxX, minY, maxY };
}

/** Saturation flow of the urban driver measured in the model (experiments/signals.ts, dt 0.25 s). */
const URBAN_SATURATION_FLOW = 1585;

export function buildView(s: Settings): View {
  const preset = presetFor(s);
  const driver: DriverParams = { ...preset, v0: s.v0 / 3.6, T: s.T, a: s.a, b: s.b, s0: s.s0, delta: s.delta };
  const laneChange: LaneChangeParams = { politeness: s.politeness, threshold: s.threshold, bSafe: s.bSafe };
  const truck: DriverParams = { ...IDM_KESTING_2007_TRUCK, T: s.T, a: s.a, b: s.b, s0: s.s0, delta: s.delta, v0: IDM_KESTING_2007_TRUCK.v0 * (driver.v0 / preset.v0) };
  if (s.scenario === "ring") {
    const mix = s.ringMix === "mixed" ? carTruckMix({ car: driver, truck, laneChange }) : uniformMix(driver, laneChange);
    const r = ringRoad({ length: s.ringLength, lanes: s.ringLanes, densityPerKm: s.ringDensity, seed: s.seed, mix, speedDrop: s.ringDisturbance, recordTrips: false });
    const b = bounds([r.link]);
    const pad = 0.04 * (b.maxX - b.minX);
    return {
      kind: "ring",
      sim: r.sim,
      links: [r.link],
      mainLink: r.link,
      countedLanes: r.link.lanes.map((l) => l.index),
      speedScale: 120 / 3.6,
      sources: [],
      intersections: [],
      preset,
      windows: [{ label: "", minX: b.minX - pad, maxX: b.maxX + pad, minY: b.minY - pad, maxY: b.maxY + pad, lanePx: s.ringLanes > 1 ? 12 : 17 }],
      caption: `Ring road, ${(s.ringLength / 1000).toFixed(1)} km, ${s.ringLanes} lane${s.ringLanes > 1 ? "s" : ""}, ${r.vehicleCount} vehicles (${r.densityPerKm.toFixed(1)} veh/km/lane). At t = 0 every vehicle drives at the equilibrium speed except one (dot), ${s.ringDisturbance} m/s slower. Traffic runs anticlockwise.`,
      perturbed: r.perturbed,
    };
  }
  if (s.scenario === "onramp") {
    const mix = carTruckMix({ car: driver, truck, laneChange });
    const o = onRampMerge({ mainInflow: s.mainInflow, rampInflow: s.rampInflow, seed: s.seed, mix, recordTrips: false });
    const b = bounds([o.main, o.ramp]);
    return {
      kind: "onramp",
      sim: o.sim,
      links: [o.main, o.ramp],
      mainLink: o.main,
      countedLanes: o.main.lanes.filter((l) => !l.closesAtEnd).map((l) => l.index),
      speedScale: 120 / 3.6,
      sources: [o.mainSource, o.rampSource],
      intersections: [],
      preset,
      windows: [
        { label: "(a) the whole 4 km section; dashed: the enlarged part", minX: b.minX - 60, maxX: b.maxX + 60, minY: b.minY - 40, maxY: b.maxY + 40, lanePx: 7 },
        { label: "(b) merge area, enlarged", minX: o.mergeStart - 300, maxX: o.mergeEnd + 80, minY: -30, maxY: 62, lanePx: 13 },
      ],
      caption: `On-ramp merge: two-lane main road with a 300 m acceleration lane at ${(o.mergeStart / 1000).toFixed(1)} km. Demand ${s.mainInflow} veh/h on the main road and ${s.rampInflow} veh/h on the ramp; 20 % trucks (thick ticks). Traffic runs left to right.`,
      perturbed: null,
    };
  }
  const g = signalGrid({
    columns: s.gridSize,
    rows: s.gridSize,
    turnShare: s.gridTurn,
    horizontalInflow: s.gridDemandH,
    verticalInflow: s.gridDemandV,
    control: s.gridControl,
    saturationFlow: URBAN_SATURATION_FLOW,
    seed: s.seed,
    driver,
    recordTrips: true,
  });
  const b = bounds(g.sim.links);
  const pad = 20;
  const names: Record<GridControl, string> = { fixed: "fixed-time, 60 s cycle, equal split", webster: "fixed-time with Webster's cycle and split", actuated: "fully actuated (stop-line presence detectors)" };
  return {
    kind: "grid",
    sim: g.sim,
    links: g.sim.links,
    mainLink: g.entryLinks[0] as Link,
    countedLanes: [0],
    speedScale: 60 / 3.6,
    sources: g.sources,
    intersections: g.intersections,
    preset,
    windows: [{ label: "", minX: b.minX - pad, maxX: b.maxX + pad, minY: b.minY - pad, maxY: b.maxY + pad, lanePx: s.gridSize > 4 ? 9 : 12 }],
    caption: `${s.gridSize} x ${s.gridSize} grid of one-way streets, 200 m blocks, ${Math.round(s.gridTurn * 100)} % of vehicles turn at each junction. Signals: ${names[s.gridControl]}. Demand ${s.gridDemandH} veh/h per east-west and ${s.gridDemandV} veh/h per north-south entry.`,
    perturbed: null,
  };
}

/**
 * Apply the panel's driver and lane-change values to every vehicle, keeping each vehicle's own
 * desired-speed factor and length (trucks stay slower and longer).
 */
export class LiveParams {
  private original = new WeakMap<Vehicle, DriverParams>();
  private applied = new WeakMap<Vehicle, number>();
  private version = 0;
  /** Desired-speed factor the scenario's vehicles were drawn with (panel v0 / preset v0 at build). */
  private buildFactor = 1;

  /** Call after building a view: vehicles created from now on carry the build-time values. */
  reset(view: View, s: Settings): void {
    this.original = new WeakMap();
    this.applied = new WeakMap();
    this.version = 0;
    this.buildFactor = s.v0 / 3.6 / view.preset.v0;
  }

  bump(): void {
    this.version++;
  }

  apply(view: View, s: Settings): void {
    const factor = s.v0 / 3.6 / view.preset.v0;
    const lc: LaneChangeParams = { politeness: s.politeness, threshold: s.threshold, bSafe: s.bSafe };
    for (const veh of view.sim.vehicles()) {
      if (this.applied.get(veh) === this.version) continue;
      let base = this.original.get(veh);
      if (!base) {
        // First sight of this vehicle: its desired speed was drawn with the build-time panel
        // value; keep it relative to the preset so later changes scale every vehicle alike.
        base = { ...veh.driver, v0: veh.driver.v0 / this.buildFactor };
        this.original.set(veh, base);
      }
      veh.driver = { ...base, v0: base.v0 * factor, T: s.T, a: s.a, b: s.b, s0: s.s0, delta: s.delta };
      veh.laneChange = lc;
      this.applied.set(veh, this.version);
    }
  }
}
