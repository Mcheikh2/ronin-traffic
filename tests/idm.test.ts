import { test } from "node:test";
import assert from "node:assert/strict";
import {
  IDM_TREIBER_2000 as P,
  MAX_DECELERATION,
  desiredGap,
  equilibriumGap,
  equilibriumSpeed,
  idmAcceleration,
  idmFreeAcceleration,
  validateDriverParams,
} from "../src/index.ts";

test("Table I parameters of Treiber et al. (2000)", () => {
  assert.ok(Math.abs(P.v0 * 3.6 - 120) < 1e-12);
  assert.equal(P.T, 1.6);
  assert.equal(P.a, 0.73);
  assert.equal(P.b, 1.67);
  assert.equal(P.delta, 4);
  assert.equal(P.s0, 2);
  assert.equal(P.length, 5);
});

test("on a free road a standing vehicle accelerates with a, and one at v0 with zero", () => {
  assert.equal(idmFreeAcceleration(P, 0), P.a);
  assert.ok(Math.abs(idmFreeAcceleration(P, P.v0)) < 1e-12);
  assert.equal(idmAcceleration(P, 0, Number.POSITIVE_INFINITY, 0), P.a);
});

test("the desired gap is s0 + vT + v dv / (2 sqrt(ab)), never below s0", () => {
  const v = 20;
  const dv = 3;
  assert.ok(Math.abs(desiredGap(P, v, dv) - (P.s0 + v * P.T + (v * dv) / (2 * Math.sqrt(P.a * P.b)))) < 1e-12);
  assert.equal(desiredGap(P, 20, -100), P.s0);
});

test("at the equilibrium gap the acceleration is zero", () => {
  for (const v of [1, 5, 10, 20, 30]) {
    const s = equilibriumGap(P, v);
    assert.ok(Math.abs(idmAcceleration(P, v, s, 0)) < 1e-9, `v=${v}`);
    assert.ok(Math.abs(equilibriumSpeed(P, s) - v) < 1e-9, `round trip v=${v}`);
  }
});

test("approaching a standing obstacle brakes, more when closer", () => {
  const far = idmAcceleration(P, 20, 100, 20);
  const near = idmAcceleration(P, 20, 40, 20);
  assert.ok(far < 0 && near < far);
});

test("acceleration never goes below the physical limit, also for overlaps", () => {
  assert.equal(idmAcceleration(P, 30, 0.01, 30), -MAX_DECELERATION);
  assert.equal(idmAcceleration(P, 30, -1, 0), -MAX_DECELERATION);
});

test("invalid parameters are refused with the field named", () => {
  assert.throws(() => validateDriverParams({ ...P, a: 0 }), /a must be > 0/);
  assert.throws(() => validateDriverParams({ ...P, T: -1 }), /T must be >= 0/);
  assert.throws(() => validateDriverParams({ ...P, v0: Number.NaN }), /v0/);
});
