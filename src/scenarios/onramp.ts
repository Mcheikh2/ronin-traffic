/**
 * On-ramp merge on an open multi-lane road, after section 3 of Kesting et al. (2007): ramp vehicles
 * enter an acceleration lane and must merge before its end, where a virtual standing vehicle sits;
 * merging drivers use politeness p = 0.
 */
import { Link } from "../network.ts";
import type { Rng } from "../rng.ts";
import { Simulation, type SimulationOptions, type Source, type VehicleSpec } from "../simulation.ts";
import { carTruckMix } from "./mix.ts";
import type { LoopDetector } from "../detectors.ts";

export interface OnRampOptions extends SimulationOptions {
  /** Main road length (m). Default 4000. */
  readonly mainLength?: number;
  /** Through lanes on the main road. Default 2. */
  readonly mainLanes?: number;
  /** Start of the acceleration lane, measured along the main road (m). Default 2600. */
  readonly mergeStart?: number;
  /** Length of the acceleration lane (m). Default 300, as in Kesting et al. (2007). */
  readonly mergeLength?: number;
  /** Length of the ramp before the acceleration lane (m). Default 250. */
  readonly rampLength?: number;
  /** Inflow at the upstream end of the main road, all lanes together (vehicles/h). Default 2400. */
  readonly mainInflow?: number;
  /** Ramp inflow (vehicles/h). Default 500, as in Kesting et al. (2007). */
  readonly rampInflow?: number;
  /** Vehicle draw; default the car/truck mix of Kesting et al. (2007). */
  readonly mix?: (rng: Rng) => VehicleSpec;
}

export interface OnRampScenario {
  readonly sim: Simulation;
  readonly main: Link;
  readonly ramp: Link;
  readonly mainSource: Source;
  readonly rampSource: Source;
  /** Detectors across all through lanes: well upstream, just upstream of the merge, and downstream. */
  readonly detectors: { readonly upstream: LoopDetector; readonly beforeMerge: LoopDetector; readonly downstream: LoopDetector };
  readonly mergeStart: number;
  readonly mergeEnd: number;
}

export function onRampMerge(options: OnRampOptions = {}): OnRampScenario {
  const mainLength = options.mainLength ?? 4000;
  const mainLanes = options.mainLanes ?? 2;
  const mergeStart = options.mergeStart ?? 2600;
  const mergeLength = options.mergeLength ?? 300;
  const rampLength = options.rampLength ?? 250;
  const mergeEnd = mergeStart + mergeLength;
  if (!(mainLanes >= 1 && Number.isInteger(mainLanes))) throw new RangeError("mainLanes must be a positive integer");
  if (!(mergeStart > 600 && mergeEnd < mainLength - 300)) throw new RangeError("the merge zone must lie inside the main road with 600 m before and 300 m after it");

  const sim = new Simulation(options);
  const main = sim.addLink(
    new Link({ id: "main", length: mainLength, lanes: mainLanes + 1, end: "exit", geometry: { kind: "line", from: { x: 0, y: 0 }, to: { x: mainLength, y: 0 } } }),
  );
  // Lane 0 is the acceleration lane.
  const accel = main.lanes[0];
  const firstThrough = main.lanes[1];
  if (!accel || !firstThrough) throw new Error("main road lanes missing");
  accel.start = mergeStart;
  accel.end = mergeEnd;
  accel.closesAtEnd = true;
  accel.allowRight = false;
  firstThrough.allowRight = false;

  // The ramp joins the acceleration lane at a shallow angle from the right (below on screen).
  const laneY = (mainLanes / 2) * main.laneWidth; // centre of lane 0, right of the centre line
  const angle = (12 * Math.PI) / 180;
  const ramp = sim.addLink(
    new Link({
      id: "ramp",
      length: rampLength,
      lanes: 1,
      end: "connect",
      geometry: {
        kind: "line",
        from: { x: mergeStart - rampLength * Math.cos(angle), y: laneY + rampLength * Math.sin(angle) },
        to: { x: mergeStart, y: laneY },
      },
    }),
  );
  ramp.connect({ link: main, lane: 0, offset: mergeStart });

  const mix = options.mix ?? carTruckMix();
  const through = main.lanes.slice(1).map((l) => l.index);
  const mainSource = sim.addSource({ id: "main", link: main, lanes: through, ratePerHour: options.mainInflow ?? 2400, vehicle: mix });
  const rampSource = sim.addSource({ id: "ramp", link: ramp, ratePerHour: options.rampInflow ?? 500, vehicle: mix, entrySpeed: 60 / 3.6 });

  const detectors = {
    upstream: sim.addDetector("upstream", main, Math.min(1000, mergeStart - 500)),
    beforeMerge: sim.addDetector("before-merge", main, mergeStart - 100),
    downstream: sim.addDetector("downstream", main, mainLength - 100),
  };
  // The upstream and before-merge detectors cover through lanes only (lane 0 does not exist there).
  return { sim, main, ramp, mainSource, rampSource, detectors, mergeStart, mergeEnd };
}
