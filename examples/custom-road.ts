/**
 * Build a network by hand with the low-level API: one straight two-lane road, a source with
 * Poisson arrivals, a loop detector, and a slow lorry that the cars overtake with MOBIL.
 *
 *   node examples/custom-road.ts
 */
import { IDM_KESTING_2007_CAR, IDM_KESTING_2007_TRUCK, Link, MOBIL_DEFAULT, Simulation } from "../src/index.ts";

const sim = new Simulation({ dt: 0.25, seed: 7 });
const road = sim.addLink(
  new Link({ id: "road", length: 5000, lanes: 2, end: "exit", geometry: { kind: "line", from: { x: 0, y: 0 }, to: { x: 5000, y: 0 } } }),
);

// 1600 vehicles per hour over both lanes, all cars with the parameters of Kesting et al. (2007).
sim.addSource({
  id: "entry",
  link: road,
  ratePerHour: 1600,
  vehicle: () => ({ kind: "car", driver: IDM_KESTING_2007_CAR, laneChange: MOBIL_DEFAULT }),
});

// A lorry limited to 60 km/h in the right-hand lane (lane 0), 300 m from the entry.
const lorry = sim.addVehicle({ kind: "truck", driver: { ...IDM_KESTING_2007_TRUCK, v0: 60 / 3.6 }, laneChange: MOBIL_DEFAULT }, road, 0, 300, 60 / 3.6);

const detector = sim.addDetector("loop at 4.5 km", road, 4500);
let changes = 0;
sim.onLaneChange = () => {
  changes += 1;
};

sim.run(240); // four minutes: the lorry drives about 4 km
// Every car started behind the lorry: the ones ahead of it now, or already gone, overtook it.
const overtook = road.lanes.reduce((n, lane) => n + lane.vehicles.filter((v) => v.x > lorry.x).length, 0) + sim.stats.exited;
console.log(`after 4 minutes the lorry is at ${(lorry.x / 1000).toFixed(2)} km and ${overtook} cars have overtaken it`);
console.log(`lane changes: ${changes}`);
console.log(`vehicles that crossed the loop at 4.5 km: ${detector.count}, harmonic mean speed ${(detector.harmonicMeanSpeed() * 3.6).toFixed(1)} km/h`);
console.log(`vehicles on the road: ${sim.vehicleCount}, waiting at the entry: ${sim.waitingCount}`);
console.log(`smallest gap between two vehicles: ${sim.minimumGap().toFixed(2)} m (negative would mean a collision)`);
