import { test } from "node:test";
import assert from "node:assert/strict";
import {
  IDM_TREIBER_2000 as P,
  idmAcceleration,
  isStringStable,
  linearCoefficients,
  ringGrowthRate,
  stringStabilityMargin,
  unstableDensityRanges,
} from "../src/index.ts";

test("analytic partial derivatives match finite differences of the IDM", () => {
  for (const k of [15, 30, 60, 100]) {
    const c = linearCoefficients(P, k / 1000);
    const h = 1e-5;
    const fs = (idmAcceleration(P, c.v, c.s + h, 0) - idmAcceleration(P, c.v, c.s - h, 0)) / (2 * h);
    const fv = (idmAcceleration(P, c.v + h, c.s, 0) - idmAcceleration(P, c.v - h, c.s, 0)) / (2 * h);
    // dv enters through max(0, .), so use a one-sided difference on the active side.
    const fdv = (idmAcceleration(P, c.v, c.s, h) - idmAcceleration(P, c.v, c.s, 0)) / h;
    assert.ok(Math.abs(fs - c.fs) < 1e-5 * Math.max(1, Math.abs(c.fs)), `fs at ${k}`);
    assert.ok(Math.abs(fv - c.fv) < 1e-5 * Math.max(1, Math.abs(c.fv)), `fv at ${k}`);
    assert.ok(Math.abs(fdv - c.fdv) < 1e-4 * Math.max(1, Math.abs(c.fdv)), `fdv at ${k}`);
  }
});

test("Table I traffic is stable at low density and unstable at intermediate density", () => {
  assert.ok(isStringStable(P, 0.01));
  assert.ok(!isStringStable(P, 0.04));
  const ranges = unstableDensityRanges(P);
  assert.equal(ranges.length, 1);
  const [lo] = ranges[0] as [number, number];
  // The margin changes sign at the reported boundary.
  assert.ok(stringStabilityMargin(P, (lo - 0.05) / 1000) > 0);
  assert.ok(stringStabilityMargin(P, (lo + 0.05) / 1000) < 0);
});

test("the finite-ring growth rate agrees in sign with the long-wave criterion on a long ring", () => {
  for (const k of [10, 15, 30, 50, 80, 120]) {
    const n = Math.round(k * 20); // 20 km ring: long waves are resolved
    const g = ringGrowthRate(P, k / 1000, n);
    assert.equal(g.rate > 1e-9, !isStringStable(P, k / 1000), `${k} veh/km: rate ${g.rate}`);
  }
});

test("larger a makes traffic more stable and larger b less (Treiber et al. 2000, II.E)", () => {
  const rho = 0.03;
  const base = stringStabilityMargin(P, rho);
  assert.ok(stringStabilityMargin({ ...P, a: 1.5 }, rho) > base);
  assert.ok(stringStabilityMargin({ ...P, b: 3 }, rho) < base);
});

test("the unstable density band narrows as the time headway grows from 2 s to 5 s", () => {
  const width = (T: number): number => unstableDensityRanges({ ...P, T }).reduce((s, [lo, hi]) => s + hi - lo, 0);
  let previous = Number.POSITIVE_INFINITY;
  for (const T of [2, 3, 4, 5]) {
    const w = width(T);
    assert.ok(w < previous, `T=${T}: width ${w}`);
    previous = w;
  }
});
