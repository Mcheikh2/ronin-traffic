/**
 * Ring road: a closed loop, the setting of Treiber et al.'s stability diagram (2000, Fig. 4) and of
 * Sugiyama et al.'s experiment (2008). The density is fixed by the number of vehicles.
 */
import { equilibriumSpeed } from "../equilibrium.ts";
import { type DriverParams, IDM_TREIBER_2000 } from "../idm.ts";
import { Link } from "../network.ts";
import type { Rng } from "../rng.ts";
import { Simulation, type SimulationOptions, type VehicleSpec } from "../simulation.ts";
import type { Vehicle } from "../vehicle.ts";

export interface RingOptions extends SimulationOptions {
  /** Circumference (m). Default 2000 m. */
  readonly length?: number;
  /** Number of lanes. Default 1. */
  readonly lanes?: number;
  /** Vehicles per km per lane. Default 30. Ignored when `vehicles` is set. */
  readonly densityPerKm?: number;
  /** Total number of vehicles (overrides the density). */
  readonly vehicles?: number;
  /** Parameters of every vehicle (default Table I of Treiber et al. 2000) ... */
  readonly driver?: DriverParams;
  /** ... or a draw per vehicle, for mixed traffic. */
  readonly mix?: (rng: Rng, index: number) => VehicleSpec;
  /** Uniform random displacement of every start position, +- this many metres. Default 0. */
  readonly jitter?: number;
  /** Reduce one vehicle's start speed by this much (m/s). Default 0 (no perturbation). */
  readonly speedDrop?: number;
  /** Index of the perturbed vehicle in lane 0; default drawn from the seed. */
  readonly perturbedVehicle?: number;
}

export interface RingScenario {
  readonly sim: Simulation;
  readonly link: Link;
  readonly length: number;
  readonly vehicleCount: number;
  /** Vehicles per km per lane actually placed. */
  readonly densityPerKm: number;
  /** The vehicle that received the speed drop, if any. */
  readonly perturbed: Vehicle | null;
}

export function ringRoad(options: RingOptions = {}): RingScenario {
  const length = options.length ?? 2000;
  const lanes = options.lanes ?? 1;
  if (!(length >= 50)) throw new RangeError("ring length must be at least 50 m");
  const sim = new Simulation(options);
  const radius = length / (2 * Math.PI);
  const link = sim.addLink(
    new Link({
      id: "ring",
      length,
      lanes,
      end: "wrap",
      geometry: { kind: "arc", center: { x: 0, y: 0 }, radius, startAngle: Math.PI / 2, sweep: -2 * Math.PI },
    }),
  );
  const total = options.vehicles ?? Math.round(((options.densityPerKm ?? 30) * length * lanes) / 1000);
  if (!(Number.isInteger(total) && total >= 1)) throw new RangeError(`a ring needs at least one vehicle, got ${total}`);
  const driver = options.driver ?? IDM_TREIBER_2000;
  const specs: VehicleSpec[] = [];
  for (let i = 0; i < total; i++) specs.push(options.mix ? options.mix(sim.rng, i) : { kind: "car", driver });

  let perturbed: Vehicle | null = null;
  const jitter = options.jitter ?? 0;
  // Distribute vehicles round-robin over lanes, then space each lane evenly.
  for (let lane = 0; lane < lanes; lane++) {
    const laneSpecs = specs.filter((_, i) => i % lanes === lane);
    const n = laneSpecs.length;
    if (n === 0) continue;
    const totalLength = laneSpecs.reduce((s, sp) => s + sp.driver.length, 0);
    const gap = (length - totalLength) / n;
    if (!(gap > 0)) throw new RangeError(`too many vehicles for a ${length} m ring: no room left between them`);
    const j = Math.min(jitter, 0.25 * gap);
    let front = 0;
    const placed: Vehicle[] = [];
    for (let i = 0; i < n; i++) {
      const sp = laneSpecs[i] as VehicleSpec;
      front += (i === 0 ? 0 : gap) + sp.driver.length;
      const x = Math.min(length - 1e-9, Math.max(0, front + (j > 0 ? sim.rng.uniform(-j, j) : 0)));
      const v = equilibriumSpeed(sp.driver, gap);
      placed.push(sim.addVehicle(sp, link, lane, x, v));
    }
    if (lane === 0 && (options.speedDrop ?? 0) > 0) {
      const k = options.perturbedVehicle ?? sim.rng.int(n);
      const veh = placed[((k % n) + n) % n] as Vehicle;
      veh.v = Math.max(0, veh.v - (options.speedDrop as number));
      perturbed = veh;
    }
  }
  return { sim, link, length, vehicleCount: total, densityPerKm: (total / lanes / length) * 1000, perturbed };
}

/**
 * Local density of each vehicle on a ring: the inverse of the front-to-front distance to its leader
 * (gap plus the leader's length, so 1/(s + l) for identical vehicles), in vehicles per km.
 */
export function localDensities(link: Link): number[] {
  const out: number[] = [];
  const L = link.length;
  for (const lane of link.lanes) {
    const arr = lane.vehicles;
    const n = arr.length;
    for (let i = 0; i < n; i++) {
      const veh = arr[i] as Vehicle;
      const lead = arr[(i + 1) % n] as Vehicle;
      let headway = lead.x - veh.x;
      if (i + 1 >= n) headway += L;
      out.push(1000 / headway);
    }
  }
  return out;
}
