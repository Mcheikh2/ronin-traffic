/**
 * MOBIL lane-change model ("Minimizing Overall Braking Induced by Lane changes").
 *
 * A. Kesting, M. Treiber, D. Helbing, "General Lane-Changing Model MOBIL for Car-Following Models",
 * Transportation Research Record 1999, 86-94 (2007):
 *
 *   safety     ã_n >= -b_safe                                        (eq. 2)
 *   incentive  ã_c - a_c + p (ã_n - a_n + ã_o - a_o) > Δa_th           (eq. 3, symmetric rules)
 *
 * c is the vehicle considering the change, o its old follower, n its new follower; a tilde marks the
 * acceleration after the prospective change. Accelerations come from the car-following model, each
 * evaluated with the parameters of the vehicle concerned (as in the paper, section 3).
 * Only the symmetric rule is implemented; the asymmetric "European" passing rule (eqs. 5-7) is not.
 */
export interface LaneChangeParams {
  /** Politeness factor p (0 = selfish, 1 = counts followers' losses fully). */
  readonly politeness: number;
  /** Changing threshold Δa_th (m/s^2). */
  readonly threshold: number;
  /** Maximum safe deceleration imposed on the new follower b_safe (m/s^2). */
  readonly bSafe: number;
}

/** Table 1 of Kesting et al. (2007) with p = 0.25 (the paper varies p from 0 to 1). */
export const MOBIL_DEFAULT: LaneChangeParams = Object.freeze({ politeness: 0.25, threshold: 0.1, bSafe: 4 });

/** Accelerations before (a) and after (ã) a prospective lane change. Missing followers contribute 0. */
export interface MobilAccelerations {
  readonly self: number;
  readonly selfNew: number;
  readonly oldFollower: number;
  readonly oldFollowerNew: number;
  readonly newFollower: number;
  readonly newFollowerNew: number;
}

/** True when the new follower would not have to brake harder than b_safe. */
export function mobilSafe(p: LaneChangeParams, newFollowerAccelerationAfter: number): boolean {
  return newFollowerAccelerationAfter >= -p.bSafe;
}

/**
 * Incentive minus threshold: a positive value means the change is worth making.
 * `politeness` overrides p, used for mandatory merges where the paper sets p = 0.
 */
export function mobilIncentive(p: LaneChangeParams, acc: MobilAccelerations, politeness = p.politeness): number {
  const own = acc.selfNew - acc.self;
  const others = acc.newFollowerNew - acc.newFollower + (acc.oldFollowerNew - acc.oldFollower);
  return own + politeness * others - p.threshold;
}

export function validateLaneChangeParams(p: LaneChangeParams): LaneChangeParams {
  if (!Number.isFinite(p.politeness)) throw new RangeError(`politeness must be finite, got ${p.politeness}`);
  if (!(Number.isFinite(p.threshold) && p.threshold >= 0)) throw new RangeError(`threshold must be >= 0, got ${p.threshold}`);
  if (!(Number.isFinite(p.bSafe) && p.bSafe > 0)) throw new RangeError(`bSafe must be > 0, got ${p.bSafe}`);
  return p;
}
