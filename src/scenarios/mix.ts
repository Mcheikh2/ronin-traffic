import { type DriverParams, IDM_KESTING_2007_CAR, IDM_KESTING_2007_TRUCK } from "../idm.ts";
import { type LaneChangeParams, MOBIL_DEFAULT } from "../mobil.ts";
import type { Rng } from "../rng.ts";
import type { VehicleSpec } from "../simulation.ts";

export interface MixOptions {
  /** Share of trucks, 0..1. Default 0.2 (Kesting et al. 2007). */
  readonly truckShare?: number;
  /** Uniform spread of each vehicle's desired speed, +- this fraction. Default 0.2. */
  readonly speedSpread?: number;
  readonly car?: DriverParams;
  readonly truck?: DriverParams;
  readonly laneChange?: LaneChangeParams;
}

/**
 * Cars and trucks as in Kesting, Treiber and Helbing (2007), section 3: 20 % trucks, desired speeds
 * spread uniformly by +-20 %. Each draw takes the same number of random numbers.
 */
export function carTruckMix(options: MixOptions = {}): (rng: Rng) => VehicleSpec {
  const share = options.truckShare ?? 0.2;
  const spread = options.speedSpread ?? 0.2;
  const car = options.car ?? IDM_KESTING_2007_CAR;
  const truck = options.truck ?? IDM_KESTING_2007_TRUCK;
  const laneChange = options.laneChange ?? MOBIL_DEFAULT;
  if (!(share >= 0 && share <= 1)) throw new RangeError("truckShare must be in [0, 1]");
  if (!(spread >= 0 && spread < 1)) throw new RangeError("speedSpread must be in [0, 1)");
  return (rng: Rng): VehicleSpec => {
    const isTruck = rng.next() < share;
    const factor = 1 + spread * (2 * rng.next() - 1);
    const base = isTruck ? truck : car;
    return { kind: isTruck ? "truck" : "car", driver: { ...base, v0: base.v0 * factor }, laneChange };
  };
}

/** Identical vehicles. */
export function uniformMix(driver: DriverParams, laneChange: LaneChangeParams = MOBIL_DEFAULT): (rng: Rng) => VehicleSpec {
  const spec: VehicleSpec = { kind: "car", driver, laneChange };
  return () => spec;
}
