import { test } from "node:test";
import assert from "node:assert/strict";
import { onRampMerge } from "../src/index.ts";

test("on-ramp: vehicles are conserved, merge before the lane end and never overlap", () => {
  const o = onRampMerge({ seed: 3, mainInflow: 2600, rampInflow: 600 });
  const accel = o.main.lanes[0];
  assert.ok(accel);
  let minGap = Number.POSITIVE_INFINITY;
  let mergedSeen = 0;
  const rampIds = new Set<number>();
  for (let i = 0; i < 4 * 1200; i++) {
    o.sim.step();
    minGap = Math.min(minGap, o.sim.minimumGap());
    for (const v of o.ramp.lanes[0]?.vehicles ?? []) rampIds.add(v.id);
    for (const v of accel.vehicles) {
      assert.ok(v.x >= o.mergeStart && v.x <= o.mergeEnd, `vehicle ${v.id} at ${v.x} outside the acceleration lane`);
    }
  }
  for (const lane of o.main.lanes.slice(1)) for (const v of lane.vehicles) if (rampIds.has(v.id)) mergedSeen++;
  const generated = o.mainSource.generated + o.rampSource.generated;
  const waiting = o.sim.waitingCount;
  assert.equal(generated, o.sim.stats.entered + waiting, "generated = entered + waiting");
  assert.equal(o.sim.stats.entered, o.sim.stats.exited + o.sim.vehicleCount, "entered = exited + on the road");
  assert.ok(minGap > 0, `minimum gap ${minGap}`);
  assert.ok(rampIds.size > 100, `only ${rampIds.size} ramp vehicles`);
  assert.ok(mergedSeen > 0, "no ramp vehicle reached a through lane");
  assert.ok(o.detectors.downstream.count > o.detectors.upstream.count, "the ramp adds no flow downstream");
});

test("on-ramp: low demand stays free-flowing upstream of the merge", () => {
  const o = onRampMerge({ seed: 1, mainInflow: 1200, rampInflow: 200 });
  o.sim.run(900);
  o.detectors.upstream.reset(o.sim.time);
  o.sim.run(900);
  assert.ok(o.detectors.upstream.harmonicMeanSpeed() * 3.6 > 80, `upstream speed ${o.detectors.upstream.harmonicMeanSpeed() * 3.6} km/h`);
});

test("on-ramp: bad geometry is refused", () => {
  assert.throws(() => onRampMerge({ mergeStart: 100 }), RangeError);
  assert.throws(() => onRampMerge({ mainLength: 2000, mergeStart: 1800 }), RangeError);
});
