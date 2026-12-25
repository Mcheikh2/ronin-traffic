import { test } from "node:test";
import assert from "node:assert/strict";
import { Rng } from "../src/index.ts";

test("the same seed gives the same sequence", () => {
  const a = new Rng(42);
  const b = new Rng(42);
  for (let i = 0; i < 1000; i++) assert.equal(a.nextUint32(), b.nextUint32());
});

test("different seeds give different sequences", () => {
  const a = new Rng(1);
  const b = new Rng(2);
  let same = 0;
  for (let i = 0; i < 100; i++) if (a.nextUint32() === b.nextUint32()) same++;
  assert.ok(same < 3, `seeds 1 and 2 agreed on ${same} of 100 draws`);
});

test("next() stays in [0, 1) and its mean is near 1/2", () => {
  const r = new Rng(7);
  let sum = 0;
  const n = 100_000;
  for (let i = 0; i < n; i++) {
    const x = r.next();
    assert.ok(x >= 0 && x < 1);
    sum += x;
  }
  assert.ok(Math.abs(sum / n - 0.5) < 0.005, `mean ${sum / n}`);
});

test("exponential() has mean 1/rate", () => {
  const r = new Rng(9);
  let sum = 0;
  const n = 100_000;
  for (let i = 0; i < n; i++) sum += r.exponential(0.5);
  assert.ok(Math.abs(sum / n - 2) < 0.05, `mean ${sum / n}`);
  assert.equal(r.exponential(0), Number.POSITIVE_INFINITY);
});

test("int() covers its range and rejects n < 1", () => {
  const r = new Rng(3);
  const seen = new Set<number>();
  for (let i = 0; i < 1000; i++) seen.add(r.int(5));
  assert.deepEqual([...seen].sort(), [0, 1, 2, 3, 4]);
  assert.throws(() => r.int(0), RangeError);
});

test("a non-finite seed is refused", () => {
  assert.throws(() => new Rng(Number.NaN), RangeError);
});
