import { test } from "node:test";
import assert from "node:assert/strict";
import { IDM_TREIBER_2000 as P, equilibriumSpeedAtDensity, localDensities, ringGrowthRate, ringRoad } from "../src/index.ts";

function speeds(r: ReturnType<typeof ringRoad>): number[] {
  return [...r.sim.vehicles()].map((v) => v.v);
}
function std(xs: number[]): number {
  const m = xs.reduce((a, b) => a + b, 0) / xs.length;
  return Math.sqrt(xs.reduce((a, b) => a + (b - m) ** 2, 0) / xs.length);
}

test("a ring keeps its vehicles and never lets two overlap (10 to 130 veh/km, 20 min)", () => {
  for (const k of [10, 30, 60, 100, 130]) {
    const r = ringRoad({ densityPerKm: k, length: 1000, seed: 5, speedDrop: 10, jitter: 0.5 });
    let minGap = Number.POSITIVE_INFINITY;
    for (let i = 0; i < 4 * 1200; i++) {
      r.sim.step();
      minGap = Math.min(minGap, r.sim.minimumGap());
    }
    assert.equal(r.sim.vehicleCount, r.vehicleCount, `${k} veh/km: vehicles lost`);
    assert.ok(minGap > 0, `${k} veh/km: minimum gap ${minGap}`);
    for (const v of r.sim.vehicles()) assert.ok(v.v >= 0 && v.x >= 0 && v.x < 1000);
  }
});

test("homogeneous start: vehicles drive at the equilibrium speed of the density", () => {
  const r = ringRoad({ densityPerKm: 15, length: 2000, seed: 1 });
  const expected = equilibriumSpeedAtDensity(P, 0.015);
  r.sim.run(60);
  for (const v of speeds(r)) assert.ok(Math.abs(v - expected) < 1e-9);
});

test("at a stable density a perturbation dies out", () => {
  const r = ringRoad({ densityPerKm: 12, length: 2000, seed: 2, speedDrop: 3 });
  r.sim.run(30);
  const early = std(speeds(r));
  r.sim.run(1200);
  const late = std(speeds(r));
  assert.ok(late < early / 100, `std ${early} -> ${late}`);
});

test("at an unstable density a small perturbation grows into a jam (phantom jam)", () => {
  const r = ringRoad({ densityPerKm: 35, length: 2000, seed: 2, speedDrop: 0.5 });
  r.sim.run(1800);
  const vs = speeds(r);
  assert.ok(Math.min(...vs) < 3, `slowest vehicle ${Math.min(...vs)} m/s`);
  assert.ok(Math.max(...vs) > 15, `fastest vehicle ${Math.max(...vs)} m/s`);
  const rho = localDensities(r.link);
  assert.ok(Math.max(...rho) > 100, `densest spot ${Math.max(...rho)} veh/km`);
});

test("measured growth of a tiny perturbation matches the linear prediction within 5 % (dt = 0.1 s)", () => {
  const L = 2000;
  const r = ringRoad({ densityPerKm: 40, length: L, seed: 1, speedDrop: 1e-4, perturbedVehicle: 0, dt: 0.1 });
  const predicted = ringGrowthRate(P, r.vehicleCount / L, r.vehicleCount).rate;
  const ts: number[] = [];
  const logs: number[] = [];
  for (let t = 0; t <= 1500; t += 5) {
    const s = std(speeds(r));
    if (t > 120 && s > 1e-7 && s < 1e-2) {
      ts.push(t);
      logs.push(Math.log(s));
    }
    if (s > 0.1) break;
    r.sim.run(5);
  }
  const mt = ts.reduce((a, b) => a + b, 0) / ts.length;
  const ml = logs.reduce((a, b) => a + b, 0) / logs.length;
  const slope = ts.reduce((a, t, i) => a + (t - mt) * ((logs[i] as number) - ml), 0) / ts.reduce((a, t) => a + (t - mt) ** 2, 0);
  assert.ok(ts.length > 20, "too few points in the linear regime");
  assert.ok(Math.abs(slope / predicted - 1) < 0.05, `measured ${slope}, predicted ${predicted}`);
});

test("local densities of an evenly spaced ring equal the global density", () => {
  const r = ringRoad({ densityPerKm: 40, length: 1000, seed: 1 });
  for (const k of localDensities(r.link)) assert.ok(Math.abs(k - 40) < 1e-9);
});

test("a detector on a ring times every crossing inside its step, also in the step that wraps", () => {
  // Added in the wave-2 review: a crossing just after the wrap used to be timed one lap early.
  const r = ringRoad({ length: 100, vehicles: 1, seed: 1 });
  const lane = r.link.lanes[0];
  assert.ok(lane);
  const got: Array<{ time: number; start: number; wrapped: boolean }> = [];
  lane.observers.push({ position: 0.5, record: (veh, time) => got.push({ time, start: r.sim.time, wrapped: veh.x >= r.length }) });
  r.sim.run(600);
  assert.ok(got.length > 20, `only ${got.length} crossings`);
  assert.ok(got.some((g) => g.wrapped), "no crossing was recorded in a step that wraps");
  for (const g of got) assert.ok(g.time >= g.start && g.time <= g.start + r.sim.dt, `crossing timed ${g.time} s in the step that starts at ${g.start} s`);
});

test("bad ring options are refused", () => {
  assert.throws(() => ringRoad({ length: 10 }), RangeError);
  assert.throws(() => ringRoad({ length: 100, vehicles: 50 }), RangeError);
  assert.throws(() => ringRoad({ vehicles: 0 }), RangeError);
});
