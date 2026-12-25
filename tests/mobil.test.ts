import { test } from "node:test";
import assert from "node:assert/strict";
import {
  IDM_KESTING_2007_CAR as CAR,
  IDM_KESTING_2007_TRUCK as TRUCK,
  type LaneChangeParams,
  carTruckMix,
  mobilIncentive,
  mobilSafe,
  ringRoad,
} from "../src/index.ts";

const SELFISH: LaneChangeParams = { politeness: 0, threshold: 0.1, bSafe: 4 };

test("incentive: own gain plus p times the followers' net change, minus the threshold (eq. 3)", () => {
  const acc = { self: -1, selfNew: 0.5, oldFollower: -0.5, oldFollowerNew: 0.2, newFollower: 0.3, newFollowerNew: -0.6 };
  const expected = 1.5 + 0.5 * (-0.9 + 0.7) - 0.1;
  assert.ok(Math.abs(mobilIncentive({ politeness: 0.5, threshold: 0.1, bSafe: 4 }, acc) - expected) < 1e-12);
  // The override is used for mandatory merges (p = 0).
  assert.ok(Math.abs(mobilIncentive({ politeness: 0.5, threshold: 0.1, bSafe: 4 }, acc, 0) - 1.4) < 1e-12);
});

test("safety: the new follower may not be made to brake harder than b_safe (eq. 2)", () => {
  assert.ok(mobilSafe(SELFISH, -3.99));
  assert.ok(!mobilSafe(SELFISH, -4.01));
});

test("a fast car stuck behind a slow truck overtakes on the free lane", () => {
  const r = ringRoad({ length: 1000, lanes: 2, vehicles: 1, driver: TRUCK, seed: 1 });
  const truck = [...r.sim.vehicles()][0];
  assert.ok(truck);
  truck.x = 500;
  truck.v = TRUCK.v0;
  const car = r.sim.addVehicle({ driver: CAR, laneChange: SELFISH }, r.link, 0, 440, TRUCK.v0);
  // Move the truck to lane 0 too (ringRoad put it there already) and run.
  assert.equal(truck.lane, 0);
  let changed = false;
  for (let i = 0; i < 4 * 30 && !changed; i++) {
    r.sim.step();
    if (car.lane === 1) changed = true;
  }
  assert.ok(changed, "the car never left the truck's lane");
});

test("no change into a gap where the new follower would brake too hard", () => {
  const r = ringRoad({ length: 1000, lanes: 2, vehicles: 1, driver: TRUCK, seed: 1 });
  const truck = [...r.sim.vehicles()][0];
  assert.ok(truck);
  truck.x = 500;
  truck.v = 5;
  const car = r.sim.addVehicle({ driver: CAR, laneChange: SELFISH }, r.link, 0, 470, 20);
  // A fast vehicle in the target lane just behind the car's position.
  r.sim.addVehicle({ driver: CAR, laneChange: SELFISH }, r.link, 1, 462, 33);
  r.sim.step();
  assert.equal(car.lane, 0, "the car cut in front of a fast follower");
});

test("polite drivers change lanes less often than selfish ones (Kesting et al. 2007, Fig. 3)", () => {
  const count = (politeness: number): number => {
    const r = ringRoad({
      length: 3000,
      lanes: 2,
      densityPerKm: 15,
      seed: 4,
      mix: (rng) => carTruckMix({ laneChange: { politeness, threshold: 0.1, bSafe: 4 } })(rng),
    });
    r.sim.run(300);
    const before = r.sim.stats.laneChanges;
    r.sim.run(900);
    return r.sim.stats.laneChanges - before;
  };
  const selfish = count(0);
  const polite = count(1);
  assert.ok(selfish > 0, "no lane changes at all");
  assert.ok(polite < selfish, `p=0: ${selfish}, p=1: ${polite}`);
});

test("multi-lane ring with mixed traffic: no overlaps and no lost vehicles", () => {
  const r = ringRoad({ length: 2000, lanes: 3, densityPerKm: 25, seed: 8, mix: (rng) => carTruckMix()(rng) });
  let minGap = Number.POSITIVE_INFINITY;
  for (let i = 0; i < 4 * 900; i++) {
    r.sim.step();
    minGap = Math.min(minGap, r.sim.minimumGap());
  }
  assert.equal(r.sim.vehicleCount, r.vehicleCount);
  assert.ok(minGap > 0, `minimum gap ${minGap}`);
  assert.ok(r.sim.stats.laneChanges > 0);
});
