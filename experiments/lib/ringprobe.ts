/** Measurements on a single-lane ring: local densities, speed statistics, jams, speed profiles. */
import type { Link, Vehicle } from "../../src/index.ts";

export interface RingSample {
  /** Smallest and largest local density 1/(front-to-front distance), veh/km. */
  readonly rhoMin: number;
  readonly rhoMax: number;
  readonly meanV: number;
  readonly minV: number;
  readonly stdV: number;
  /** Vehicles slower than 1 m/s. */
  readonly stopped: number;
  /** Separate groups of vehicles slower than 1 m/s. */
  readonly jams: number;
}

export const STOPPED = 1;

/** One sample of lane 0 of a ring link. */
export function sampleRing(link: Link): RingSample {
  const lane = link.lanes[0];
  if (!lane) throw new Error("ring has no lanes");
  const vs = lane.vehicles;
  const n = vs.length;
  let rhoMin = Infinity;
  let rhoMax = 0;
  let sum = 0;
  let sum2 = 0;
  let minV = Infinity;
  let stopped = 0;
  let jams = 0;
  for (let i = 0; i < n; i++) {
    const veh = vs[i] as Vehicle;
    const lead = vs[(i + 1) % n] as Vehicle;
    const headway = lead.x - veh.x + (i + 1 >= n ? link.length : 0);
    const rho = 1000 / headway;
    if (rho < rhoMin) rhoMin = rho;
    if (rho > rhoMax) rhoMax = rho;
    sum += veh.v;
    sum2 += veh.v * veh.v;
    if (veh.v < minV) minV = veh.v;
    if (veh.v < STOPPED) {
      stopped++;
      // A jam starts at a stopped vehicle whose follower (upstream neighbour) is moving.
      const follower = vs[(i - 1 + n) % n] as Vehicle;
      if (follower.v >= STOPPED) jams++;
    }
  }
  if (stopped === n && n > 0) jams = 1;
  const meanV = sum / n;
  return { rhoMin, rhoMax, meanV, minV, stdV: Math.sqrt(Math.max(0, sum2 / n - meanV * meanV)), stopped, jams };
}

/**
 * Speed at `bins` equally spaced points along lane 0, interpolated linearly between the vehicle
 * behind and the vehicle ahead of each point (the ring wraps).
 */
export function speedProfile(link: Link, bins: number): Float64Array {
  const lane = link.lanes[0];
  const out = new Float64Array(bins);
  if (!lane || lane.vehicles.length === 0) return out;
  const vs = lane.vehicles;
  const n = vs.length;
  const L = link.length;
  let j = 0; // index of the first vehicle at or ahead of the point
  for (let b = 0; b < bins; b++) {
    const x = ((b + 0.5) * L) / bins;
    while (j < n && (vs[j] as Vehicle).x < x) j++;
    const ahead = vs[j % n] as Vehicle;
    const behind = vs[(j - 1 + n) % n] as Vehicle;
    let xa = ahead.x;
    let xb = behind.x;
    if (j >= n) xa += L;
    if (j === 0) xb -= L;
    const w = xa > xb ? (x - xb) / (xa - xb) : 0;
    out[b] = behind.v + (ahead.v - behind.v) * w;
  }
  return out;
}

/**
 * Propagation velocity (m/s) of a speed pattern: the shift that maximises the correlation between
 * profiles `lag` samples apart. Positive = downstream, negative = upstream.
 */
export function patternVelocity(profiles: readonly Float64Array[], binSize: number, sampleDt: number, lag: number, maxShift: number): number {
  const first = profiles[0];
  if (!first || profiles.length <= lag) return NaN;
  const nb = first.length;
  const centred = profiles.map((p) => {
    let m = 0;
    for (const v of p) m += v;
    m /= nb;
    return p.map((v) => v - m);
  });
  let best = -Infinity;
  let bestShift = 0;
  for (let s = -maxShift; s <= maxShift; s++) {
    let acc = 0;
    for (let t = 0; t + lag < centred.length; t++) {
      const a = centred[t] as Float64Array;
      const b = centred[t + lag] as Float64Array;
      for (let i = 0; i < nb; i++) acc += (a[i] as number) * (b[(((i + s) % nb) + nb) % nb] as number);
    }
    if (acc > best) {
      best = acc;
      bestShift = s;
    }
  }
  return (bestShift * binSize) / (lag * sampleDt);
}
