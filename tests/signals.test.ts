import { test } from "node:test";
import assert from "node:assert/strict";
import {
  ActuatedController,
  FixedTimeController,
  IDM_URBAN,
  type SignalState,
  measureSaturationFlow,
  signalGrid,
  webster,
} from "../src/index.ts";

const PHASES = [{ groups: [0] }, { groups: [1] }];

test("fixed-time: green, amber, all-red, then the other phase, repeating every cycle", () => {
  const c = new FixedTimeController("x", PHASES, { greens: [20, 10], amber: 3, allRed: 2, offset: 0 });
  assert.equal(c.cycle, 40);
  const at = (t: number): [SignalState, SignalState] => {
    c.update(t);
    return [c.state(0), c.state(1)];
  };
  assert.deepEqual(at(0), ["green", "red"]);
  assert.deepEqual(at(19.9), ["green", "red"]);
  assert.deepEqual(at(20), ["amber", "red"]);
  assert.deepEqual(at(23), ["red", "red"]);
  assert.deepEqual(at(25), ["red", "green"]);
  assert.deepEqual(at(35), ["red", "amber"]);
  assert.deepEqual(at(38), ["red", "red"]);
  assert.deepEqual(at(40), ["green", "red"]);
  assert.deepEqual(at(81), ["green", "red"]);
});

test("fixed-time: bad plans are refused", () => {
  assert.throws(() => new FixedTimeController("x", PHASES, { greens: [20], amber: 3, allRed: 2, offset: 0 }), RangeError);
  assert.throws(() => new FixedTimeController("x", [{ groups: [0] }, { groups: [0] }], { greens: [20, 20], amber: 3, allRed: 2, offset: 0 }), RangeError);
});

test("actuated: rests in green without a conflicting call", () => {
  const calls = [false, false];
  const c = new ActuatedController("x", PHASES, { minGreen: 5, maxGreen: 30, passage: 2, amber: 3, allRed: 2 }, (g) => calls[g] ?? false);
  for (let t = 0; t < 120; t += 0.25) c.update(t);
  assert.equal(c.state(0), "green");
});

test("actuated: gaps out once the zone stays empty for the passage time after minimum green", () => {
  const calls = [true, true];
  const c = new ActuatedController("x", PHASES, { minGreen: 5, maxGreen: 30, passage: 2, amber: 3, allRed: 2 }, (g) => calls[g] ?? false);
  let t = 0;
  for (; t < 3; t += 0.25) c.update(t);
  calls[0] = false; // phase 0's zone empties at t = 3
  let amberAt = Number.NaN;
  for (; t < 20; t += 0.25) {
    c.update(t);
    if (c.state(0) === "amber" && Number.isNaN(amberAt)) amberAt = t;
  }
  // Minimum green (5 s) ends later than the gap (3 + 2 s), so the phase ends at 5 s.
  assert.equal(amberAt, 5);
  assert.equal(c.ends["gap-out"], 1);
  assert.equal(c.state(1), "green"); // 5 + 3 + 2 = 10 s
});

test("actuated: maxes out under continuous demand on both approaches", () => {
  const c = new ActuatedController("x", PHASES, { minGreen: 5, maxGreen: 30, passage: 2, amber: 3, allRed: 2 }, () => true);
  let amberAt = Number.NaN;
  for (let t = 0; t < 40; t += 0.25) {
    c.update(t);
    if (c.state(0) === "amber" && Number.isNaN(amberAt)) amberAt = t;
  }
  assert.equal(amberAt, 30);
  assert.equal(c.ends["max-out"], 1);
});

test("Webster: C0 = (1.5 L + 5) / (1 - Y), greens split by flow ratio", () => {
  const p = webster([600, 300], 1800, 10);
  const Y = 600 / 1800 + 300 / 1800;
  assert.ok(Math.abs(p.cycle - (1.5 * 10 + 5) / (1 - Y)) < 1e-12);
  assert.ok(Math.abs((p.greens[0] as number) / (p.greens[1] as number) - 2) < 1e-12);
  assert.ok(Math.abs((p.greens[0] as number) + (p.greens[1] as number) + 10 - p.cycle) < 1e-9);
  assert.ok(webster([1700, 1700], 1800, 10).oversaturated);
});

test("saturation flow of the urban driver set is measured, deterministic and plausible", () => {
  const a = measureSaturationFlow(IDM_URBAN);
  const b = measureSaturationFlow(IDM_URBAN);
  assert.equal(a.flowPerHour, b.flowPerHour);
  assert.ok(a.headway > 1.5 && a.headway < 3, `headway ${a.headway} s`);
  // Crossings are in order and the first vehicles start up slower than the saturation headway.
  for (let i = 1; i < a.crossings.length; i++) assert.ok((a.crossings[i] as number) > (a.crossings[i - 1] as number));
  assert.ok((a.crossings[1] as number) - (a.crossings[0] as number) > a.headway);
});

for (const control of ["fixed", "webster", "actuated"] as const) {
  test(`grid (${control}): conflicting approaches are never green together, nobody runs a red, vehicles are conserved`, () => {
    const g = signalGrid({ seed: 2, control, horizontalInflow: 450, verticalInflow: 300, saturationFlow: 1600 });
    let minGap = Number.POSITIVE_INFINITY;
    for (let i = 0; i < 4 * 1200; i++) {
      g.sim.step();
      for (const n of g.intersections) {
        const a = n.controller.state(0);
        const b = n.controller.state(1);
        assert.ok(a === "red" || b === "red", `${n.id}: both approaches ${a}/${b} at t=${g.sim.time}`);
      }
      if (i % 4 === 0) minGap = Math.min(minGap, g.sim.minimumGap());
    }
    assert.equal(g.sim.stats.redLightViolations, 0);
    assert.ok(minGap > 0, `minimum gap ${minGap}`);
    const generated = g.sources.reduce((s, src) => s + src.generated, 0);
    assert.equal(generated, g.sim.stats.entered + g.sim.waitingCount);
    assert.equal(g.sim.stats.entered, g.sim.stats.exited + g.sim.vehicleCount);
    // Demand is 3 x 450 + 3 x 300 = 2250 veh/h, so about 750 vehicles arrive in 20 minutes.
    assert.ok(g.sim.stats.exited > 600, `only ${g.sim.stats.exited} trips finished`);
  });
}

test("grid: Webster control without a saturation flow is refused", () => {
  assert.throws(() => signalGrid({ control: "webster" }), /saturationFlow/);
});
