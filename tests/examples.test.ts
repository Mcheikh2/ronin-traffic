/** The examples in examples/ run and print what their comments promise. */
import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const run = (file: string, ...args: string[]): string => execFileSync(process.execPath, [path.join(root, "examples", file), ...args], { encoding: "utf8", timeout: 120_000 });

test("ring-road example prints eight samples and is deterministic", () => {
  const a = run("ring-road.ts", "35");
  const b = run("ring-road.ts", "35");
  assert.match(a, /70 vehicles on a 2 km ring \(35 veh\/km\)/);
  assert.equal(a.match(/^t = /gm)?.length, 8);
  assert.equal(a, b, "same seed, same output");
});

test("signal-grid example compares three controls", () => {
  const out = run("signal-grid.ts", "300");
  assert.match(out, /saturation flow measured in the model: \d+ veh\/h/);
  for (const c of ["fixed", "webster", "actuated"]) assert.match(out, new RegExp(`^${c}\\s+throughput\\s+\\d+ veh/h`, "m"));
});

test("custom-road example overtakes the lorry without collisions", () => {
  const out = run("custom-road.ts");
  const overtook = Number(/(\d+) cars have overtaken it/.exec(out)?.[1]);
  const gap = Number(/smallest gap between two vehicles: (-?[\d.]+) m/.exec(out)?.[1]);
  assert.ok(overtook > 0, out);
  assert.ok(gap > 0, out);
});
