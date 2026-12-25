/**
 * Linear stability of homogeneous IDM traffic.
 *
 * Linearising dv_n/dt = f(s_n, v_n, dv_n) (dv_n = v_n - v_{n-1}, the approaching rate) around the
 * equilibrium (se, ve, 0) with partial derivatives fs > 0, fv < 0, fdv < 0 gives, for a perturbation
 * proportional to z^n e^(lambda t) with z = e^(i theta),
 *
 *   lambda^2 - lambda (fv + fdv (1 - w)) + fs (1 - w) = 0,   w = e^(-i theta).
 *
 * On a ring of N vehicles theta = 2 pi k / N for k = 1 .. N-1. For an infinite platoon the long-wave
 * limit theta -> 0 gives the string-stability condition
 *
 *   fv^2 / 2 + fv fdv - fs >= 0          (stable),
 *
 * the standard result reviewed in R. E. Wilson and J. A. Ward, "Car-following models: fifty years of
 * linear stability analysis", Transportation Planning and Technology 34 (2011). The derivation used
 * here is written out in docs/EXPLANATION.md.
 */
import { type DriverParams, speedRatioPower } from "./idm.ts";
import { equilibriumGap, equilibriumSpeedAtDensity, jamDensity } from "./equilibrium.ts";

export interface LinearCoefficients {
  /** Equilibrium gap (m). */
  readonly s: number;
  /** Equilibrium speed (m/s). */
  readonly v: number;
  /** Partial derivative of the acceleration with respect to the gap (1/s^2). */
  readonly fs: number;
  /** Partial derivative with respect to the own speed (1/s). */
  readonly fv: number;
  /** Partial derivative with respect to the approaching rate (1/s). */
  readonly fdv: number;
}

/** Analytic partial derivatives of the IDM acceleration at the equilibrium of density rho (veh/m). */
export function linearCoefficients(p: DriverParams, rho: number): LinearCoefficients {
  const v = equilibriumSpeedAtDensity(p, rho);
  const s = v > 0 ? equilibriumGap(p, v) : 1 / rho - p.length;
  const sStar = p.s0 + v * p.T;
  const fs = (2 * p.a * sStar * sStar) / (s * s * s);
  const dFreeDv = v > 0 ? (p.delta * speedRatioPower(v, p.v0, p.delta)) / v : p.delta === 1 ? 1 / p.v0 : 0;
  const fv = -p.a * (dFreeDv + (2 * sStar * p.T) / (s * s));
  const fdv = -((sStar * v) / (s * s)) * Math.sqrt(p.a / p.b);
  return { s, v, fs, fv, fdv };
}

/** fv^2/2 + fv*fdv - fs: non-negative means string stable (long-wave limit). Units 1/s^2. */
export function stringStabilityMargin(p: DriverParams, rho: number): number {
  const c = linearCoefficients(p, rho);
  return 0.5 * c.fv * c.fv + c.fv * c.fdv - c.fs;
}

export function isStringStable(p: DriverParams, rho: number): boolean {
  return stringStabilityMargin(p, rho) >= 0;
}

/**
 * Density ranges (vehicles/km/lane) where homogeneous flow is linearly string unstable,
 * found by scanning `samples` densities between 0.5 veh/km and just below jam density and
 * refining each sign change by bisection.
 */
export function unstableDensityRanges(p: DriverParams, samples = 2000): Array<[number, number]> {
  const kMax = jamDensity(p) * 1000 * (1 - 1e-6);
  const kMin = 0.5;
  const margin = (k: number): number => stringStabilityMargin(p, k / 1000);
  const refine = (lo: number, hi: number): number => {
    const sLo = margin(lo) < 0;
    for (let i = 0; i < 60; i++) {
      const mid = 0.5 * (lo + hi);
      if (margin(mid) < 0 === sLo) lo = mid;
      else hi = mid;
    }
    return 0.5 * (lo + hi);
  };
  const ranges: Array<[number, number]> = [];
  let prevK = kMin;
  let prevUnstable = margin(kMin) < 0;
  let start = prevUnstable ? kMin : Number.NaN;
  for (let i = 1; i <= samples; i++) {
    const k = kMin + ((kMax - kMin) * i) / samples;
    const unstable = margin(k) < 0;
    if (unstable !== prevUnstable) {
      const edge = refine(prevK, k);
      if (unstable) start = edge;
      else ranges.push([start, edge]);
    }
    prevK = k;
    prevUnstable = unstable;
  }
  if (prevUnstable) ranges.push([start, kMax]);
  return ranges;
}

export interface RingGrowth {
  /** Largest real part of all eigenvalues (1/s); positive means the homogeneous state is unstable. */
  readonly rate: number;
  /** Mode number k (wave number 2 pi k / N) of the fastest-growing perturbation. */
  readonly mode: number;
  /** Imaginary part of that eigenvalue (rad/s). */
  readonly omega: number;
}

/**
 * Exact linear growth rate of perturbations of homogeneous flow on a ring of n identical vehicles
 * at density rho (veh/m). Accounts for the finite ring, unlike the long-wave criterion.
 */
export function ringGrowthRate(p: DriverParams, rho: number, n: number): RingGrowth {
  if (!(n >= 2)) throw new RangeError("a ring needs at least two vehicles for a growth rate");
  const { fs, fv, fdv } = linearCoefficients(p, rho);
  let best: RingGrowth = { rate: Number.NEGATIVE_INFINITY, mode: 0, omega: 0 };
  for (let k = 1; k < n; k++) {
    const theta = (2 * Math.PI * k) / n;
    // 1 - w with w = e^{-i theta}
    const oneMinusWRe = 1 - Math.cos(theta);
    const oneMinusWIm = Math.sin(theta);
    // B = fv + fdv (1 - w), C = fs (1 - w); lambda = (B +- sqrt(B^2 - 4C)) / 2
    const bRe = fv + fdv * oneMinusWRe;
    const bIm = fdv * oneMinusWIm;
    const cRe = fs * oneMinusWRe;
    const cIm = fs * oneMinusWIm;
    const dRe = bRe * bRe - bIm * bIm - 4 * cRe;
    const dIm = 2 * bRe * bIm - 4 * cIm;
    const mod = Math.hypot(dRe, dIm);
    const sqRe = Math.sqrt(Math.max(0, (mod + dRe) / 2));
    const sqIm = (dIm < 0 ? -1 : 1) * Math.sqrt(Math.max(0, (mod - dRe) / 2));
    for (const sign of [1, -1]) {
      const lRe = 0.5 * (bRe + sign * sqRe);
      const lIm = 0.5 * (bIm + sign * sqIm);
      if (lRe > best.rate) best = { rate: lRe, mode: k, omega: lIm };
    }
  }
  return best;
}
