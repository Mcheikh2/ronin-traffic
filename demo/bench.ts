/**
 * Browser benchmark page (demo/bench.html). It times the demo's own code in the browser:
 *
 * - the simulation step, in batches of at least about 120 ms (as experiments/performance.ts does
 *   in Node), because one step of a small network is shorter than the browser's timer resolution;
 * - one animation frame of the demo: one simulation step plus PlanView.draw on a canvas the size
 *   of the demo's plan view, for `frames` frames driven by requestAnimationFrame.
 *
 * Results are written as JSON into <pre id="out"> and body[data-done] is set to "1".
 * experiments/browser-bench.ts drives this page in headless Chrome. Query parameters:
 *   sizes=1000,3000,10000,30000,100000   vehicle counts (100 to 300000)
 *   frames=120                measured frames per case (20 to 600)
 */
import { PlanView } from "./plan.ts";
import { applyPreset, buildView, DEFAULTS, type Settings, type View } from "./views.ts";

interface Row {
  readonly scenario: string;
  readonly vehicles: number;
  /** Median of batched step timings, ms per step. */
  readonly stepMs: number;
  /** Median main-thread time of PlanView.draw per frame, ms. */
  readonly drawMs: number;
  /** Median main-thread time of step + draw per frame, ms. */
  readonly workMs: number;
  /** Median interval between animation frames while stepping and drawing, ms. */
  readonly frameIntervalMs: number;
  readonly frames: number;
}

const params = new URLSearchParams(location.search);
const sizes = (params.get("sizes") ?? "1000,3000,10000,30000,100000")
  .split(",")
  .map(Number)
  .filter((n) => Number.isInteger(n) && n >= 100 && n <= 300000);
const framesWanted = Math.min(600, Math.max(20, Math.round(Number(params.get("frames") ?? 120)) || 120));
const out = document.getElementById("out") as HTMLPreElement;
const status = document.getElementById("status") as HTMLElement;
const canvas = document.getElementById("plan") as HTMLCanvasElement;
const plan = new PlanView(canvas);

function median(xs: readonly number[]): number {
  const s = [...xs].sort((a, b) => a - b);
  const n = s.length;
  if (n === 0) return NaN;
  return n % 2 ? (s[(n - 1) / 2] as number) : ((s[n / 2 - 1] as number) + (s[n / 2] as number)) / 2;
}

function settingsFor(lanes: 1 | 3, n: number): Settings {
  const s: Settings = { ...DEFAULTS, scenario: "ring", seed: 1 };
  s.ringLanes = lanes;
  s.ringMix = lanes === 1 ? "identical" : "mixed";
  s.ringDensity = lanes === 1 ? 25 : 20;
  s.ringLength = (n / lanes / s.ringDensity) * 1000;
  applyPreset(s);
  return s;
}

function batchedStepMs(view: View): number {
  const sim = view.sim;
  for (let i = 0; i < 20; i++) sim.step();
  let t0 = performance.now();
  for (let i = 0; i < 5; i++) sim.step();
  const per = Math.max(1e-3, (performance.now() - t0) / 5);
  const k = Math.max(5, Math.ceil(120 / per));
  const all: number[] = [];
  for (let b = 0; b < 5; b++) {
    t0 = performance.now();
    for (let i = 0; i < k; i++) sim.step();
    all.push((performance.now() - t0) / k);
  }
  return median(all);
}

function frameLoop(view: View, frames: number): Promise<{ draw: number[]; work: number[]; intervals: number[] }> {
  const warm = 15;
  const draw: number[] = [];
  const work: number[] = [];
  const intervals: number[] = [];
  return new Promise((resolve) => {
    let last = NaN;
    let i = 0;
    const tick = (ts: number): void => {
      if (i > warm && Number.isFinite(last)) intervals.push(ts - last);
      last = ts;
      const t0 = performance.now();
      view.sim.step();
      const t1 = performance.now();
      plan.draw(view);
      const t2 = performance.now();
      if (i >= warm) {
        draw.push(t2 - t1);
        work.push(t2 - t0);
      }
      i++;
      if (i < warm + frames) requestAnimationFrame(tick);
      else resolve({ draw, work, intervals });
    };
    requestAnimationFrame(tick);
  });
}

async function main(): Promise<void> {
  const rows: Row[] = [];
  for (const lanes of [1, 3] as const) {
    for (const n of sizes) {
      const scenario = lanes === 1 ? "ring, 1 lane, IDM" : "ring, 3 lanes, IDM + MOBIL";
      status.textContent = `${scenario}, ${n} vehicles`;
      const view = buildView(settingsFor(lanes, n));
      plan.layout(view);
      const stepMs = batchedStepMs(view);
      const frames = n >= 50000 ? Math.min(framesWanted, 60) : framesWanted;
      const f = await frameLoop(view, frames);
      rows.push({
        scenario,
        vehicles: view.sim.vehicleCount,
        stepMs,
        drawMs: median(f.draw),
        workMs: median(f.work),
        frameIntervalMs: median(f.intervals),
        frames,
      });
    }
  }
  out.textContent = JSON.stringify({ userAgent: navigator.userAgent, devicePixelRatio: window.devicePixelRatio, canvas: { width: canvas.clientWidth, height: canvas.clientHeight }, rows }, null, 1);
  status.textContent = "done";
  document.body.dataset["done"] = "1";
}

main().catch((err: unknown) => {
  out.textContent = JSON.stringify({ error: err instanceof Error ? err.message : String(err) });
  document.body.dataset["done"] = "1";
});
