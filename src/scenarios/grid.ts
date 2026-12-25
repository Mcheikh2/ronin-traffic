/**
 * A grid of signalised intersections on one-way streets (directions alternate, as in Manhattan).
 * Every intersection has two approaches, one per street, and two phases, so no movements conflict:
 * a vehicle either goes straight or turns onto the crossing street, and only one approach is green.
 * Intersections are points: a vehicle crosses the 12 m box in no time, like the stop line model of
 * most IDM-based simulators.
 */
import { IDM_URBAN, type DriverParams } from "../idm.ts";
import { Link, type Vec2 } from "../network.ts";
import { ACTUATED_DEFAULT, ActuatedController, type ActuatedSettings, FixedTimeController, type SignalController, webster, type WebsterPlan } from "../signals.ts";
import { Simulation, type SimulationOptions, type Source } from "../simulation.ts";
import { uniformMix } from "./mix.ts";

export type GridControl = "fixed" | "webster" | "actuated";

export interface GridOptions extends SimulationOptions {
  readonly columns?: number;
  readonly rows?: number;
  /** Distance between intersection centres (m). Default 200. */
  readonly spacing?: number;
  /** Length of the entry and exit links outside the grid (m). Default 200. */
  readonly approachLength?: number;
  /** Share of vehicles turning at an intersection. Default 0.2. */
  readonly turnShare?: number;
  /** Arrival rate at each horizontal (east-west) street entry, vehicles/h. Default 400. */
  readonly horizontalInflow?: number;
  /** Arrival rate at each vertical (north-south) street entry, vehicles/h. Default 400. */
  readonly verticalInflow?: number;
  readonly control?: GridControl;
  /** Fixed-time plan for control "fixed": green per phase (s). Default 25 s each (60 s cycle). */
  readonly fixedGreens?: readonly [number, number];
  readonly amber?: number;
  readonly allRed?: number;
  readonly actuated?: ActuatedSettings;
  /** Saturation flow (vehicles/h of green) for control "webster"; required for that control. */
  readonly saturationFlow?: number;
  /** Length of the presence detection zone before each stop line (m). Default 30. */
  readonly detectorZone?: number;
  readonly driver?: DriverParams;
}

export interface Intersection {
  readonly id: string;
  readonly column: number;
  readonly row: number;
  readonly position: Vec2;
  readonly controller: SignalController;
  /** Approach links: group 0 is the horizontal street, group 1 the vertical street. */
  readonly approaches: readonly [Link, Link];
  /** Webster plan when control is "webster". */
  readonly plan: WebsterPlan | null;
  /** Expected approach flows from the demand and turning shares (vehicles/h). */
  readonly expectedFlows: readonly [number, number];
}

export interface GridScenario {
  readonly sim: Simulation;
  readonly intersections: readonly Intersection[];
  readonly sources: readonly Source[];
  readonly entryLinks: readonly Link[];
  readonly exitLinks: readonly Link[];
  readonly control: GridControl;
  /** Total arrival rate over all entries (vehicles/h). */
  readonly demand: number;
}

const BOX = 12; // width of an intersection box (m)

interface StreetPlan {
  readonly horizontal: boolean;
  readonly index: number;
  /** Intersection centres along the street, in the direction of travel. */
  readonly nodes: Vec2[];
  readonly nodeIds: number[];
  /** Unit direction of travel. */
  readonly dir: Vec2;
}

export function signalGrid(options: GridOptions = {}): GridScenario {
  const nx = options.columns ?? 3;
  const ny = options.rows ?? 3;
  const spacing = options.spacing ?? 200;
  const approach = options.approachLength ?? 200;
  const turn = options.turnShare ?? 0.2;
  const control = options.control ?? "actuated";
  const zone = options.detectorZone ?? 30;
  const amber = options.amber ?? 3;
  const allRed = options.allRed ?? 2;
  const driver = options.driver ?? IDM_URBAN;
  if (!(nx >= 1 && ny >= 1 && Number.isInteger(nx) && Number.isInteger(ny))) throw new RangeError("columns and rows must be positive integers");
  if (!(spacing > BOX + 20)) throw new RangeError(`spacing must exceed ${BOX + 20} m`);
  if (!(turn >= 0 && turn < 1)) throw new RangeError("turnShare must be in [0, 1)");
  if (control === "webster" && !(options.saturationFlow && options.saturationFlow > 0)) {
    throw new RangeError("control 'webster' needs saturationFlow (vehicles/h), e.g. from measureSaturationFlow()");
  }

  const sim = new Simulation(options);
  const nodePos = (i: number, j: number): Vec2 => ({ x: i * spacing, y: j * spacing });
  const nodeId = (i: number, j: number): number => j * nx + i;

  // Streets: rows run east on even rows and west on odd rows; columns run south on even columns
  // and north on odd columns.
  const streets: StreetPlan[] = [];
  for (let j = 0; j < ny; j++) {
    const east = j % 2 === 0;
    const cols = [...Array(nx).keys()];
    if (!east) cols.reverse();
    streets.push({ horizontal: true, index: j, nodes: cols.map((i) => nodePos(i, j)), nodeIds: cols.map((i) => nodeId(i, j)), dir: { x: east ? 1 : -1, y: 0 } });
  }
  for (let i = 0; i < nx; i++) {
    const south = i % 2 === 0;
    const rows = [...Array(ny).keys()];
    if (!south) rows.reverse();
    streets.push({ horizontal: false, index: i, nodes: rows.map((j) => nodePos(i, j)), nodeIds: rows.map((j) => nodeId(i, j)), dir: { x: 0, y: south ? 1 : -1 } });
  }

  const half = BOX / 2;
  const off = (p: Vec2, d: Vec2, s: number): Vec2 => ({ x: p.x + d.x * s, y: p.y + d.y * s });
  /** incoming[node][group] and outgoing[node][group] links. */
  const incoming = new Map<number, [Link | null, Link | null]>();
  const outgoing = new Map<number, [Link | null, Link | null]>();
  for (let k = 0; k < nx * ny; k++) {
    incoming.set(k, [null, null]);
    outgoing.set(k, [null, null]);
  }
  const entryLinks: Link[] = [];
  const exitLinks: Link[] = [];
  const streetLinks: Link[][] = [];

  for (const st of streets) {
    const g = st.horizontal ? 0 : 1;
    const name = st.horizontal ? `row${st.index}` : `col${st.index}`;
    const first = st.nodes[0] as Vec2;
    const last = st.nodes[st.nodes.length - 1] as Vec2;
    const links: Link[] = [];
    // Entry link: from outside to the first stop line.
    const entry = new Link({
      id: `${name}-in`,
      length: approach - half,
      lanes: 1,
      end: "connect",
      geometry: { kind: "line", from: off(first, st.dir, -approach), to: off(first, st.dir, -half) },
    });
    links.push(entry);
    entryLinks.push(entry);
    for (let k = 0; k + 1 < st.nodes.length; k++) {
      const a = st.nodes[k] as Vec2;
      const b = st.nodes[k + 1] as Vec2;
      links.push(
        new Link({
          id: `${name}-${k}`,
          length: spacing - BOX,
          lanes: 1,
          end: "connect",
          geometry: { kind: "line", from: off(a, st.dir, half), to: off(b, st.dir, -half) },
        }),
      );
    }
    const exit = new Link({
      id: `${name}-out`,
      length: approach - half,
      lanes: 1,
      end: "exit",
      geometry: { kind: "line", from: off(last, st.dir, half), to: off(last, st.dir, approach) },
    });
    links.push(exit);
    exitLinks.push(exit);
    for (const l of links) sim.addLink(l);
    streetLinks.push(links);
    // links[k] ends at node k; links[k+1] leaves node k.
    for (let k = 0; k < st.nodes.length; k++) {
      const node = st.nodeIds[k] as number;
      (incoming.get(node) as [Link | null, Link | null])[g] = links[k] as Link;
      (outgoing.get(node) as [Link | null, Link | null])[g] = links[k + 1] as Link;
    }
  }

  // Connections: straight on along the street, or turn onto the crossing street.
  for (let node = 0; node < nx * ny; node++) {
    const inc = incoming.get(node) as [Link, Link];
    const out = outgoing.get(node) as [Link, Link];
    for (const g of [0, 1] as const) {
      const from = inc[g];
      const straight = out[g];
      const cross = out[g === 0 ? 1 : 0];
      if (turn < 1) from.connect({ link: straight, lane: 0, offset: 0 }, 1 - turn);
      if (turn > 0) from.connect({ link: cross, lane: 0, offset: 0 }, turn);
    }
  }

  // Expected link flows from the demand, by fixed-point iteration (turning shares < 1 converge).
  const hIn = options.horizontalInflow ?? 400;
  const vIn = options.verticalInflow ?? 400;
  const flow = new Map<Link, number>();
  for (const l of sim.links) flow.set(l, 0);
  for (const e of entryLinks) flow.set(e, e.id.startsWith("row") ? hIn : vIn);
  for (let iter = 0; iter < 500; iter++) {
    const next = new Map<Link, number>();
    for (const l of sim.links) next.set(l, entryLinks.includes(l) ? (flow.get(l) as number) : 0);
    for (const l of sim.links) {
      if (l.end !== "connect") continue;
      const total = l.outgoing.reduce((s, o) => s + o.weight, 0);
      for (const o of l.outgoing) next.set(o.to.link, (next.get(o.to.link) as number) + ((flow.get(l) as number) * o.weight) / total);
    }
    let change = 0;
    for (const l of sim.links) change = Math.max(change, Math.abs((next.get(l) as number) - (flow.get(l) as number)));
    for (const [l, q] of next) flow.set(l, q);
    if (change < 1e-9) break;
  }

  const intersections: Intersection[] = [];
  const phases = [{ groups: [0] }, { groups: [1] }];
  for (let j = 0; j < ny; j++) {
    for (let i = 0; i < nx; i++) {
      const node = nodeId(i, j);
      const inc = incoming.get(node) as [Link, Link];
      const expected: [number, number] = [flow.get(inc[0]) as number, flow.get(inc[1]) as number];
      const id = `n${i}-${j}`;
      let controller: SignalController;
      let plan: WebsterPlan | null = null;
      if (control === "actuated") {
        const sense = (group: number): boolean => {
          const lane = (inc[group] as Link).lanes[0];
          const lastVeh = lane ? lane.vehicles[lane.vehicles.length - 1] : undefined;
          return lastVeh !== undefined && lastVeh.x >= (inc[group] as Link).length - zone;
        };
        controller = new ActuatedController(id, phases, options.actuated ?? ACTUATED_DEFAULT, sense);
      } else if (control === "webster") {
        plan = webster(expected, options.saturationFlow as number, 2 * (amber + allRed));
        controller = new FixedTimeController(id, phases, { greens: plan.greens, amber, allRed, offset: 0 });
      } else {
        const greens = options.fixedGreens ?? [25, 25];
        controller = new FixedTimeController(id, phases, { greens, amber, allRed, offset: 0 });
      }
      sim.addController(controller);
      inc[0].signal = { controller, group: 0 };
      inc[1].signal = { controller, group: 1 };
      intersections.push({ id, column: i, row: j, position: nodePos(i, j), controller, approaches: inc, plan, expectedFlows: expected });
    }
  }

  const mix = uniformMix(driver);
  const sources: Source[] = entryLinks.map((l) =>
    sim.addSource({ id: l.id, link: l, ratePerHour: l.id.startsWith("row") ? hIn : vIn, vehicle: mix }),
  );
  const demand = ny * hIn + nx * vIn;
  return { sim, intersections, sources, entryLinks, exitLinks, control, demand };
}
