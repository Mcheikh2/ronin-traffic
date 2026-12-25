/**
 * Intelligent Driver Model (IDM).
 *
 * M. Treiber, A. Hennecke, D. Helbing, "Congested traffic states in empirical observations and
 * microscopic simulations", Phys. Rev. E 62, 1805 (2000), eqs. (6) and (7) with s1 = 0:
 *
 *   dv/dt = a [ 1 - (v/v0)^delta - (s*(v, dv)/s)^2 ]
 *   s*(v, dv) = s0 + v T + v dv / (2 sqrt(a b))
 *
 * s is the bumper-to-bumper gap to the leader and dv = v - v_leader is the approaching rate.
 * All quantities are SI: metres, seconds, metres per second.
 */
export interface DriverParams {
  /** Desired speed v0 (m/s). */
  readonly v0: number;
  /** Safe time headway T (s). */
  readonly T: number;
  /** Maximum acceleration a (m/s^2). */
  readonly a: number;
  /** Comfortable deceleration b (m/s^2). */
  readonly b: number;
  /** Minimum gap in standing traffic s0 (m). */
  readonly s0: number;
  /** Acceleration exponent delta. */
  readonly delta: number;
  /** Vehicle length l (m). */
  readonly length: number;
}

/** Physical braking limit on a dry road (Kesting et al. 2007 quote about 9 m/s^2). */
export const MAX_DECELERATION = 9;

/** Table I of Treiber, Hennecke and Helbing (2000): the freeway parameter set of the IDM paper. */
export const IDM_TREIBER_2000: DriverParams = Object.freeze({
  v0: 120 / 3.6,
  T: 1.6,
  a: 0.73,
  b: 1.67,
  s0: 2,
  delta: 4,
  length: 5,
});

/**
 * Car and truck parameters used with MOBIL in Kesting, Treiber and Helbing (2007), section 3:
 * T = 1.2 s, a = 1.5 m/s^2, b = 2 m/s^2, s0 = 2 m; cars 120 km/h and 4 m, trucks 80 km/h and 12 m.
 */
export const IDM_KESTING_2007_CAR: DriverParams = Object.freeze({
  v0: 120 / 3.6,
  T: 1.2,
  a: 1.5,
  b: 2,
  s0: 2,
  delta: 4,
  length: 4,
});

export const IDM_KESTING_2007_TRUCK: DriverParams = Object.freeze({
  ...IDM_KESTING_2007_CAR,
  v0: 80 / 3.6,
  length: 12,
});

/**
 * An urban parameter set chosen for this project's signalised grid (not taken from a paper):
 * 50 km/h, T = 1.2 s, a = 1.2 m/s^2, b = 2 m/s^2, s0 = 2 m, length 5 m.
 */
export const IDM_URBAN: DriverParams = Object.freeze({
  v0: 50 / 3.6,
  T: 1.2,
  a: 1.2,
  b: 2,
  s0: 2,
  delta: 4,
  length: 5,
});

/** (v/v0)^delta with an exact multiplication path for the common delta = 4. */
export function speedRatioPower(v: number, v0: number, delta: number): number {
  const r = v / v0;
  if (delta === 4) {
    const r2 = r * r;
    return r2 * r2;
  }
  if (delta === 1) return r;
  if (delta === 2) return r * r;
  return Math.pow(r, delta);
}

/** Desired dynamic gap s*(v, dv), eq. (7) with s1 = 0. Never smaller than s0. */
export function desiredGap(p: DriverParams, v: number, dv: number): number {
  const dynamic = v * p.T + (v * dv) / (2 * Math.sqrt(p.a * p.b));
  return p.s0 + Math.max(0, dynamic);
}

/**
 * IDM acceleration for a vehicle at speed v with gap s to a leader approached at rate dv.
 * A non-positive gap (overlap) returns the physical braking limit instead of an infinite value.
 * The result is never below -MAX_DECELERATION.
 */
export function idmAcceleration(p: DriverParams, v: number, s: number, dv: number): number {
  const free = 1 - speedRatioPower(v, p.v0, p.delta);
  if (!(s > 0)) return -MAX_DECELERATION;
  const ratio = desiredGap(p, v, dv) / s;
  const acc = p.a * (free - ratio * ratio);
  return acc < -MAX_DECELERATION ? -MAX_DECELERATION : acc;
}

/** IDM acceleration on a free road (no leader in sight). */
export function idmFreeAcceleration(p: DriverParams, v: number): number {
  return p.a * (1 - speedRatioPower(v, p.v0, p.delta));
}

/** Check that a parameter set is physically meaningful; throws a RangeError naming the field. */
export function validateDriverParams(p: DriverParams): DriverParams {
  const positive: (keyof DriverParams)[] = ["v0", "a", "b", "delta", "length"];
  for (const k of positive) {
    if (!(Number.isFinite(p[k]) && p[k] > 0)) throw new RangeError(`driver parameter ${k} must be > 0, got ${p[k]}`);
  }
  const nonNegative: (keyof DriverParams)[] = ["T", "s0"];
  for (const k of nonNegative) {
    if (!(Number.isFinite(p[k]) && p[k] >= 0)) throw new RangeError(`driver parameter ${k} must be >= 0, got ${p[k]}`);
  }
  return p;
}
