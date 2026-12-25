import type { Vehicle } from "./vehicle.ts";

/** Something that is told when a vehicle's front crosses a fixed position on a lane. */
export interface CrossingObserver {
  readonly position: number;
  record(veh: Vehicle, time: number): void;
}

/**
 * A virtual induction loop: counts vehicles crossing a cross-section and sums their speeds,
 * like the "virtual detectors" of Treiber, Hennecke and Helbing (2000).
 */
export class LoopDetector implements CrossingObserver {
  readonly id: string;
  readonly position: number;
  count = 0;
  private speedSum = 0;
  private inverseSpeedSum = 0;
  lastCrossing = Number.NEGATIVE_INFINITY;
  private since = 0;

  constructor(id: string, position: number) {
    this.id = id;
    this.position = position;
  }

  record(veh: Vehicle, time: number): void {
    this.count += 1;
    this.speedSum += veh.v;
    this.inverseSpeedSum += 1 / Math.max(veh.v, 0.1);
    this.lastCrossing = time;
  }

  /** Start a new counting interval at `time`. */
  reset(time: number): void {
    this.count = 0;
    this.speedSum = 0;
    this.inverseSpeedSum = 0;
    this.since = time;
  }

  /** Flow since the last reset, vehicles per hour (summed over the lanes it covers). */
  flowPerHour(time: number): number {
    const span = time - this.since;
    return span > 0 ? (this.count / span) * 3600 : 0;
  }

  /** Arithmetic mean of crossing speeds (m/s), NaN when nothing crossed. */
  timeMeanSpeed(): number {
    return this.count > 0 ? this.speedSum / this.count : Number.NaN;
  }

  /** Harmonic mean of crossing speeds (m/s), an estimate of the space-mean speed. */
  harmonicMeanSpeed(): number {
    return this.count > 0 ? this.count / this.inverseSpeedSum : Number.NaN;
  }
}
