/**
 * Homogeneous equilibrium of identical IDM vehicles.
 *
 * Treiber, Hennecke and Helbing (2000), eq. (8): se(v) = (s0 + v T) / sqrt(1 - (v/v0)^delta),
 * and eq. (12): s = 1/rho - l. The equilibrium speed Ve(s) is the inverse of se(v), found by
 * bisection because it has no closed form for delta = 4.
 */
import { type DriverParams, speedRatioPower } from "./idm.ts";

/** Equilibrium gap (m) at speed v (m/s); infinite at and above v0. */
export function equilibriumGap(p: DriverParams, v: number): number {
  if (v <= 0) return p.s0;
  const free = 1 - speedRatioPower(v, p.v0, p.delta);
  if (free <= 0) return Number.POSITIVE_INFINITY;
  return (p.s0 + v * p.T) / Math.sqrt(free);
}

/** Equilibrium speed (m/s) for a gap s (m): the speed at which the IDM acceleration is zero. */
export function equilibriumSpeed(p: DriverParams, s: number): number {
  if (!(s > p.s0)) return 0;
  if (s === Number.POSITIVE_INFINITY) return p.v0;
  let lo = 0;
  let hi = p.v0;
  // 80 halvings reach the resolution of a double for speeds below 1000 m/s.
  for (let i = 0; i < 80; i++) {
    const mid = 0.5 * (lo + hi);
    if (equilibriumGap(p, mid) < s) lo = mid;
    else hi = mid;
  }
  return 0.5 * (lo + hi);
}

/** Gap (m) per vehicle at density rho (vehicles per metre per lane). */
export function gapAtDensity(p: DriverParams, rho: number): number {
  return 1 / rho - p.length;
}

/** Equilibrium speed (m/s) at density rho (vehicles per metre per lane). */
export function equilibriumSpeedAtDensity(p: DriverParams, rho: number): number {
  if (!(rho > 0)) return p.v0;
  return equilibriumSpeed(p, gapAtDensity(p, rho));
}

/** Equilibrium flow Qe(rho) in vehicles per second per lane, for rho in vehicles per metre per lane. */
export function equilibriumFlow(p: DriverParams, rho: number): number {
  if (!(rho > 0)) return 0;
  return rho * equilibriumSpeedAtDensity(p, rho);
}

/** Jam density 1/(s0 + l): standing vehicles at the minimum gap (vehicles per metre per lane). */
export function jamDensity(p: DriverParams): number {
  return 1 / (p.s0 + p.length);
}

export interface FundamentalDiagramPoint {
  /** Density, vehicles per km per lane. */
  readonly densityPerKm: number;
  /** Speed, km/h. */
  readonly speedKmh: number;
  /** Flow, vehicles per hour per lane. */
  readonly flowPerHour: number;
}

/** Sample the equilibrium fundamental diagram on a density grid given in vehicles/km/lane. */
export function equilibriumDiagram(p: DriverParams, densitiesPerKm: readonly number[]): FundamentalDiagramPoint[] {
  return densitiesPerKm.map((k) => {
    const rho = k / 1000;
    const v = equilibriumSpeedAtDensity(p, rho);
    return { densityPerKm: k, speedKmh: v * 3.6, flowPerHour: rho * v * 3600 };
  });
}

/** Maximum of the equilibrium flow (static capacity) by golden-section search; vehicles/h/lane and veh/km. */
export function equilibriumCapacity(p: DriverParams): { flowPerHour: number; densityPerKm: number } {
  let lo = 1e-6;
  let hi = jamDensity(p) * (1 - 1e-9);
  const g = (Math.sqrt(5) - 1) / 2;
  let x1 = hi - g * (hi - lo);
  let x2 = lo + g * (hi - lo);
  let f1 = equilibriumFlow(p, x1);
  let f2 = equilibriumFlow(p, x2);
  for (let i = 0; i < 200; i++) {
    if (f1 < f2) {
      lo = x1;
      x1 = x2;
      f1 = f2;
      x2 = lo + g * (hi - lo);
      f2 = equilibriumFlow(p, x2);
    } else {
      hi = x2;
      x2 = x1;
      f2 = f1;
      x1 = hi - g * (hi - lo);
      f1 = equilibriumFlow(p, x1);
    }
  }
  const rho = 0.5 * (lo + hi);
  return { flowPerHour: equilibriumFlow(p, rho) * 3600, densityPerKm: rho * 1000 };
}
