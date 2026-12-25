/**
 * Saturation flow of a signalised stop line: the discharge rate of a standing queue once the light
 * turns green, measured in the model itself (not assumed), as Webster's method needs it.
 */
import { type DriverParams, IDM_URBAN } from "./idm.ts";
import { type Lane, Link } from "./network.ts";
import { FixedTimeController } from "./signals.ts";
import { Simulation } from "./simulation.ts";

export interface SaturationMeasurement {
  /** Vehicles per hour of green. */
  readonly flowPerHour: number;
  /** Mean headway (s) between the vehicles used. */
  readonly headway: number;
  /** Crossing times of every vehicle after green onset (s). */
  readonly crossings: readonly number[];
  /** Queue positions used: from `first` to `last` (1-based, inclusive). */
  readonly first: number;
  readonly last: number;
}

/**
 * Release a standing queue of `queue` identical vehicles at green and time their crossings of the
 * stop line. The saturation headway is the mean headway from the `first`-th to the `last`-th vehicle
 * (the first few lose time starting up, as the Highway Capacity Manual's method assumes).
 */
export function measureSaturationFlow(driver: DriverParams = IDM_URBAN, queue = 25, first = 5, last = 20, dt = 0.25): SaturationMeasurement {
  if (!(last > first && queue >= last)) throw new RangeError("need first < last <= queue");
  const sim = new Simulation({ dt, seed: 1 });
  const approachLength = queue * (driver.length + driver.s0) + 50;
  const approach = sim.addLink(new Link({ id: "approach", length: approachLength, lanes: 1, end: "connect", geometry: { kind: "line", from: { x: -approachLength, y: 0 }, to: { x: 0, y: 0 } } }));
  const after = sim.addLink(new Link({ id: "after", length: 600, lanes: 1, end: "exit", geometry: { kind: "line", from: { x: 0, y: 0 }, to: { x: 600, y: 0 } } }));
  approach.connect({ link: after, lane: 0, offset: 0 });
  const ctl = new FixedTimeController("discharge", [{ groups: [0] }, { groups: [1] }], { greens: [600, 1], amber: 3, allRed: 2, offset: 0 });
  sim.addController(ctl);
  approach.signal = { controller: ctl, group: 0 };
  const crossings: number[] = [];
  (approach.lanes[0] as Lane).observers.push({ position: approachLength, record: (_veh, time) => crossings.push(time) });
  for (let k = queue - 1; k >= 0; k--) {
    const x = approachLength - driver.s0 - k * (driver.length + driver.s0);
    sim.addVehicle({ driver }, approach, 0, x, 0);
  }
  while (crossings.length < last && sim.time < 600) sim.step();
  if (crossings.length < last) throw new Error("the queue did not discharge within 600 s");
  const headway = ((crossings[last - 1] as number) - (crossings[first - 1] as number)) / (last - first);
  return { flowPerHour: 3600 / headway, headway, crossings, first, last };
}
