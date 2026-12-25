import type { DriverParams } from "./idm.ts";
import type { LaneChangeParams } from "./mobil.ts";
import type { Connection, Link } from "./network.ts";
import type { Rng } from "./rng.ts";

export type VehicleKind = "car" | "truck";

/**
 * One vehicle. Position `x` is the front bumper measured along its current link (m); `lane` is the
 * lane index on that link (0 = rightmost). Fields are mutable for speed: the simulation owns them.
 */
export class Vehicle {
  readonly id: number;
  readonly kind: VehicleKind;
  /** Replaceable between steps (the demo changes parameters live). */
  driver: DriverParams;
  laneChange: LaneChangeParams;
  /** Per-vehicle random stream for route choices, so a vehicle's route does not depend on what others do. */
  readonly rng: Rng;

  link: Link;
  lane: number;
  x: number;
  v: number;
  /** Acceleration computed in the current step (m/s^2). */
  acc = 0;
  /** Gap to the leader or obstacle seen in the current step (m). */
  gap = Number.POSITIVE_INFINITY;
  /** Speed of that leader (m/s); 0 for a standing obstacle. */
  leadV = 0;
  /** Downstream connection chosen when the vehicle entered its link; null means it leaves at the end. */
  next: Connection | null = null;

  /**
   * Decision at a non-green stop line, kept until the light is green again or the vehicle leaves
   * the link: 0 = none yet, 1 = stop, 2 = go on through.
   */
  signalDecision = 0;
  /** Time of the last lane change (s). */
  lastLaneChange = Number.NEGATIVE_INFINITY;
  /** Forced braking until this time (demo perturbations and experiments). */
  brakeUntil = Number.NEGATIVE_INFINITY;
  brakeDecel = 0;

  /** Distance travelled since creation (m). */
  odometer = 0;
  /** Time the vehicle was generated, including time spent waiting to enter (s). */
  readonly departTime: number;
  /** Time the vehicle entered the network (s). */
  enterTime: number;
  /** Sum over traversed links of length / desired speed (s): the delay reference. */
  freeFlowTime = 0;
  /** Number of stops (speed falling below 0.5 m/s after exceeding 2 m/s). */
  stops = 0;
  moving = true;

  constructor(init: {
    id: number;
    kind: VehicleKind;
    driver: DriverParams;
    laneChange: LaneChangeParams;
    rng: Rng;
    link: Link;
    lane: number;
    x: number;
    v: number;
    departTime: number;
    enterTime: number;
  }) {
    this.id = init.id;
    this.kind = init.kind;
    this.driver = init.driver;
    this.laneChange = init.laneChange;
    this.rng = init.rng;
    this.link = init.link;
    this.lane = init.lane;
    this.x = init.x;
    this.v = init.v;
    this.departTime = init.departTime;
    this.enterTime = init.enterTime;
    this.moving = init.v > 2;
  }

  get length(): number {
    return this.driver.length;
  }
}

/** Record of a vehicle that left the network. */
export interface TripRecord {
  readonly id: number;
  readonly kind: VehicleKind;
  readonly departTime: number;
  readonly enterTime: number;
  readonly exitTime: number;
  readonly distance: number;
  readonly freeFlowTime: number;
  readonly stops: number;
}

/** Delay of a finished trip: travel time from generation minus free-flow time (s). */
export function tripDelay(t: TripRecord): number {
  return t.exitTime - t.departTime - t.freeFlowTime;
}
