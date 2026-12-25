import { test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { type Simulation, carTruckMix, onRampMerge, ringRoad, signalGrid } from "../src/index.ts";

type Factory = (seed: number) => Simulation;

const SCENARIOS: Record<string, Factory> = {
  "ring, one lane": (seed) => ringRoad({ seed, densityPerKm: 35, jitter: 0.3, speedDrop: 2 }).sim,
  "ring, three lanes, mixed": (seed) => ringRoad({ seed, lanes: 3, densityPerKm: 20, mix: (rng) => carTruckMix()(rng) }).sim,
  "on-ramp": (seed) => onRampMerge({ seed, mainInflow: 2800, rampInflow: 600 }).sim,
  "grid, actuated": (seed) => signalGrid({ seed, control: "actuated", horizontalInflow: 500, verticalInflow: 350 }).sim,
  "grid, fixed-time": (seed) => signalGrid({ seed, control: "fixed", horizontalInflow: 500, verticalInflow: 350 }).sim,
};

function hashes(make: Factory, seed: number): string[] {
  const sim = make(seed);
  const out: string[] = [];
  for (const t of [60, 300, 600]) {
    sim.run(t - sim.time);
    out.push(sim.stateHash());
  }
  return out;
}

for (const [name, make] of Object.entries(SCENARIOS)) {
  test(`${name}: the same seed reproduces the same states`, () => {
    assert.deepEqual(hashes(make, 11), hashes(make, 11));
  });
  test(`${name}: another seed gives other states`, () => {
    assert.notDeepEqual(hashes(make, 11), hashes(make, 12));
  });
}

test("the library never calls Math.random or reads the clock", () => {
  const src = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "src");
  const files: string[] = [];
  const walk = (dir: string): void => {
    for (const e of readdirSync(dir, { withFileTypes: true })) {
      if (e.isDirectory()) walk(path.join(dir, e.name));
      else if (e.name.endsWith(".ts")) files.push(path.join(dir, e.name));
    }
  };
  walk(src);
  assert.ok(files.length > 5);
  for (const f of files) {
    const text = readFileSync(f, "utf8");
    assert.ok(!/Math\.random\s*\(/.test(text), `${f} calls Math.random`);
    assert.ok(!/Date\.now\s*\(|performance\.now\s*\(/.test(text), `${f} reads the clock`);
  }
});
