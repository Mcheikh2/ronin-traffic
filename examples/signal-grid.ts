/**
 * Fixed-time against actuated signals on a 3 x 3 grid of one-way streets.
 *
 *   node examples/signal-grid.ts [demandPerEntry]
 *
 * Runs each control for 10 minutes of warm-up and 30 measured minutes with the same seed and
 * prints throughput, mean delay and stops of the trips that ended in the measured period.
 */
import { type GridControl, measureSaturationFlow, signalGrid, tripDelay } from "../src/index.ts";

const demand = Number(process.argv[2] ?? 450);
if (!(demand > 0 && demand <= 1200)) throw new RangeError("demand must lie between 0 and 1200 veh/h per entry");

// Webster timing needs the saturation flow; measure it in the model (a standing queue released at green).
const saturationFlow = measureSaturationFlow().flowPerHour;
console.log(`saturation flow measured in the model: ${saturationFlow.toFixed(0)} veh/h of green`);

for (const control of ["fixed", "webster", "actuated"] as GridControl[]) {
  const grid = signalGrid({ columns: 3, rows: 3, horizontalInflow: demand, verticalInflow: demand, control, saturationFlow, seed: 1 });
  grid.sim.run(600);
  const from = grid.sim.trips.length;
  grid.sim.run(1800);
  const trips = grid.sim.trips.slice(from);
  const delay = trips.reduce((s, t) => s + tripDelay(t), 0) / Math.max(1, trips.length);
  const stops = trips.reduce((s, t) => s + t.stops, 0) / Math.max(1, trips.length);
  console.log(
    `${control.padEnd(9)} throughput ${String(Math.round(trips.length * 2)).padStart(5)} veh/h   mean delay ${delay.toFixed(1).padStart(6)} s   stops ${stops.toFixed(2)}   in network ${grid.sim.vehicleCount}`,
  );
}
