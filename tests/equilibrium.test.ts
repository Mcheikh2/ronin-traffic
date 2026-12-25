import { test } from "node:test";
import assert from "node:assert/strict";
import { IDM_TREIBER_2000 as P, equilibriumCapacity, equilibriumDiagram, equilibriumFlow, jamDensity } from "../src/index.ts";

test("jam density is 1 / (s0 + l)", () => {
  assert.ok(Math.abs(jamDensity(P) - 1 / 7) < 1e-15);
  assert.equal(equilibriumFlow(P, jamDensity(P)), 0);
});

test("low-density limit: flow approaches v0 * rho", () => {
  const rho = 0.0005; // 0.5 veh/km
  assert.ok(Math.abs(equilibriumFlow(P, rho) / (P.v0 * rho) - 1) < 0.01);
});

test("high-density branch follows (1 - rho (l + s0)) / T for delta = 4", () => {
  const rho = 0.1; // 100 veh/km, speed well below v0
  const approx = (1 - rho * (P.length + P.s0)) / P.T;
  assert.ok(Math.abs(equilibriumFlow(P, rho) / approx - 1) < 0.01);
});

test("the capacity is the maximum of the equilibrium flow", () => {
  const cap = equilibriumCapacity(P);
  const grid = equilibriumDiagram(P, Array.from({ length: 280 }, (_, i) => 0.5 + i * 0.5));
  for (const pt of grid) assert.ok(pt.flowPerHour <= cap.flowPerHour + 1e-6, `${pt.densityPerKm} veh/km`);
  // Treiber et al. (2000), Fig. 4 caption: Qmax is close to the outflow Qout = 1689 veh/h for this set.
  assert.ok(cap.flowPerHour > 1650 && cap.flowPerHour < 1800, `capacity ${cap.flowPerHour}`);
});
