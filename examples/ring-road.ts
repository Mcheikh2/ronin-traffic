/**
 * A phantom jam on a ring road, with the parameters of Treiber, Hennecke and Helbing (2000).
 *
 *   node examples/ring-road.ts [densityPerKm]
 *
 * Prints, every five simulated minutes, the mean and slowest speed and the state hash. Run it
 * twice: the hashes are the same, because the simulation is deterministic for a given seed.
 */
import { equilibriumSpeedAtDensity, IDM_TREIBER_2000, ringGrowthRate, ringRoad } from "../src/index.ts";

const density = Number(process.argv[2] ?? 35);
if (!(density > 0 && density < 140)) throw new RangeError("density must lie between 0 and 140 veh/km");

const ring = ringRoad({ length: 2000, densityPerKm: density, seed: 1, speedDrop: 0.1 });
const growth = ringGrowthRate(IDM_TREIBER_2000, ring.vehicleCount / ring.length, ring.vehicleCount);
console.log(
  `${ring.vehicleCount} vehicles on a 2 km ring (${density} veh/km); equilibrium speed ` +
    `${(equilibriumSpeedAtDensity(IDM_TREIBER_2000, density / 1000) * 3.6).toFixed(1)} km/h; ` +
    `linear growth rate ${growth.rate.toExponential(2)} 1/s (${growth.rate > 0 ? "unstable" : "stable"})`,
);

const lane = ring.link.lanes[0];
if (!lane) throw new Error("the ring has no lane");
for (let minute = 5; minute <= 40; minute += 5) {
  ring.sim.run(5 * 60);
  const speeds = lane.vehicles.map((v) => v.v * 3.6);
  const mean = speeds.reduce((a, b) => a + b, 0) / speeds.length;
  console.log(
    `t = ${String(minute).padStart(2)} min   mean ${mean.toFixed(1).padStart(5)} km/h   slowest ${Math.min(...speeds).toFixed(1).padStart(5)} km/h   hash ${ring.sim.stateHash()}`,
  );
}
