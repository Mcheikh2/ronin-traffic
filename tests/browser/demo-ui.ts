/**
 * Browser check of the demo page: serve the project on 127.0.0.1, open the demo in headless Chrome
 * through playwright-core and drive its controls (Run/Pause, Step, Reset, Brake one vehicle, the
 * speed menu, the scenario tabs, a slider, a menu, "Restore published parameters" and the keys),
 * and checks that bad addresses (a fractional lane count, a ring that cannot be built) still load.
 * Prints one line per check and exits with 1 if a check fails or the page logs an error.
 *
 *   npm run test:browser                     builds first, then runs this file
 *   node tests/browser/demo-ui.ts [--port 47371]
 *
 * Not part of `npm test`, because it needs Google Chrome: the CHROME_PATH environment variable if
 * set, otherwise the installed Chrome (playwright-core's "chrome" channel). Nothing is downloaded.
 */
import { existsSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { chromium, type Browser, type Page } from "playwright-core";
import { createDemoServer, HOST, listen, parsePort } from "../../server/serve.ts";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const args = process.argv.slice(2);
const port = args.includes("--port") ? parsePort(args) : 47371;

if (!existsSync(path.join(root, "dist", "demo", "app.js"))) {
  console.error("dist/demo/app.js is missing: run `npm run build` first (or use `npm run test:browser`).");
  process.exit(1);
}

let passed = 0;
let failed = 0;
function check(name: string, ok: boolean, detail = ""): void {
  if (ok) passed++;
  else failed++;
  console.log(`${ok ? "ok  " : "FAIL"}  ${name}${detail ? `  [${detail}]` : ""}`);
}

/** The measurement table under the figures, as label -> value. */
async function table(page: Page): Promise<Map<string, string>> {
  const rows = await page.$$eval("#measure-body tr", (trs) => trs.map((tr) => [tr.querySelector("th")?.textContent ?? "", tr.querySelector("td")?.textContent ?? ""]));
  return new Map(rows.map(([k, v]) => [k ?? "", v ?? ""]));
}

/** Step number and state hash from the table's last row ("State hash, step N"). */
async function state(page: Page): Promise<{ step: number; hash: string }> {
  for (const [k, v] of await table(page)) {
    const m = /^State hash, step (\d+)$/.exec(k);
    if (m) return { step: Number(m[1]), hash: v };
  }
  throw new Error("the measurement table has no state hash row");
}

/** The table refreshes at most every 300 ms while the page animates. */
const settle = (page: Page, ms = 400): Promise<void> => page.waitForTimeout(ms);
const blur = (page: Page): Promise<void> => page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
/** A query parameter of the page address (the demo keeps its settings there). */
const param = (page: Page, key: string): string | null => new URL(page.url()).searchParams.get(key);

async function pressSteps(page: Page, n: number): Promise<void> {
  await blur(page);
  for (let i = 0; i < n; i++) await page.keyboard.press(".");
  await settle(page);
}

const server = createDemoServer({ root, port });
let browser: Browser | undefined;
const errors: string[] = [];
try {
  await listen(server, port);
  const chromePath = process.env["CHROME_PATH"];
  try {
    browser = chromePath ? await chromium.launch({ executablePath: chromePath, headless: true }) : await chromium.launch({ channel: "chrome", headless: true });
  } catch (err) {
    throw new Error(`could not start Chrome (${err instanceof Error ? err.message.split("\n")[0] : String(err)}); install Google Chrome or set CHROME_PATH`);
  }
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 });
  page.on("console", (msg) => {
    if (msg.type() === "error") errors.push(msg.text());
  });
  page.on("pageerror", (err) => errors.push(err.message));
  const base = `http://${HOST}:${port}/`;
  console.log(`demo check: Chrome ${browser.version()}, headless, ${base}`);

  // Ring road, opened paused.
  await page.goto(`${base}?scenario=ring&paused=1`, { waitUntil: "load" });
  await page.waitForSelector("body[data-ready='1']");
  const canvas = await page.$eval("#plan", (c) => [(c as HTMLCanvasElement).width, (c as HTMLCanvasElement).height]);
  check("the page loads and sizes the plan canvas", (canvas[0] ?? 0) > 0 && (canvas[1] ?? 0) > 0, `${canvas.join(" x ")} px`);
  const s0 = await state(page);
  await settle(page, 600);
  const s0b = await state(page);
  check("paused=1 in the address opens the page paused", (await page.textContent("#play")) === "Run" && s0b.step === s0.step, `step ${s0.step}, then ${s0b.step}`);

  await page.click("#step");
  const s1 = await state(page);
  check("Step advances one step of 0.25 s", s1.step === s0.step + 1, `step ${s1.step}`);

  await pressSteps(page, 1);
  const s2 = await state(page);
  check('the "." key advances one step', s2.step === s1.step + 1, `step ${s2.step}`);

  const below0 = (await table(page)).get("Vehicles below 1 m/s") ?? "";
  await page.click("#brake");
  await pressSteps(page, 14);
  const below1 = (await table(page)).get("Vehicles below 1 m/s") ?? "";
  check("Brake one vehicle stops a vehicle (6 m/s² for 4 s)", below0.startsWith("0 ") && !below1.startsWith("0 "), `below 1 m/s: ${below0}, 3.5 s later ${below1}`);

  await page.click("#play");
  const r0 = await state(page);
  await settle(page, 1000);
  const r1 = await state(page);
  check("Run starts the simulation", (await page.textContent("#play")) === "Pause" && r1.step > r0.step + 20, `step ${r0.step}, 1 s later ${r1.step}`);
  await page.click("#play");
  await settle(page);
  const p0 = await state(page);
  await settle(page, 600);
  const p1 = await state(page);
  check("Pause stops it", (await page.textContent("#play")) === "Run" && p1.step === p0.step, `step ${p0.step}, then ${p1.step}`);

  await blur(page);
  await page.keyboard.press(" ");
  await settle(page, 600);
  const spaceRuns = (await page.textContent("#play")) === "Pause";
  await page.keyboard.press(" ");
  await settle(page);
  check("Space starts and pauses", spaceRuns && (await page.textContent("#play")) === "Run");

  await page.focus("#step");
  await page.keyboard.press(" ");
  await settle(page, 600);
  const focusedRuns = (await page.textContent("#play")) === "Pause";
  await blur(page);
  await page.keyboard.press(" ");
  await settle(page);
  check("Space starts the simulation also while the Step button has focus", focusedRuns && (await page.textContent("#play")) === "Run");

  await page.selectOption("#speed", "200");
  check("the speed menu is written to the address", param(page, "speed") === "200", `speed=${param(page, "speed")}`);

  await page.locator("#p-v0").fill("100");
  const v0Out = await page.textContent('output[for="p-v0"]');
  check("the desired-speed slider updates its readout and the address", v0Out === "100 km/h" && param(page, "v0") === "100", `${v0Out}, v0=${param(page, "v0")}`);
  await page.getByRole("button", { name: "Restore published parameters" }).click();
  const v0Back = await page.textContent('output[for="p-v0"]');
  check("Restore published parameters puts v0 back to 120 km/h (Treiber et al. 2000)", v0Back === "120 km/h" && param(page, "v0") === "120", `${v0Back}, v0=${param(page, "v0")}`);

  await page.click("#reset");
  await pressSteps(page, 40);
  const h1 = await state(page);
  await page.click("#reset");
  await pressSteps(page, 40);
  const h2 = await state(page);
  check("Reset and 40 steps give the same state hash twice", h1.step === 40 && h2.step === 40 && h1.hash === h2.hash, `${h1.hash} / ${h2.hash}`);
  await blur(page);
  await page.keyboard.press("r");
  await settle(page);
  const afterR = await state(page);
  check('the "r" key resets the scenario', afterR.step === 0, `step ${h2.step}, then ${afterR.step}`);

  await page.locator("#p-ringLanes").fill("3");
  await settle(page);
  const lanesTable = await table(page);
  check("the Lanes slider rebuilds the ring with three lanes", lanesTable.has("Lane changes, last 5 min") && param(page, "lanes") === "3", `lanes=${param(page, "lanes")}`);

  // On-ramp.
  await page.click("[data-scenario='onramp']");
  await page.click("#play");
  await settle(page, 1500);
  const onramp = await table(page);
  check(
    "the On-ramp tab switches the scenario",
    (await page.getAttribute("[data-scenario='onramp']", "aria-selected")) === "true" && onramp.has("Waiting at the entries") && param(page, "scenario") === "onramp",
    `vehicles on the road: ${onramp.get("Vehicles on the road")}`,
  );
  await page.locator("#p-mainInflow").fill("3600");
  check("the main-road demand slider is written to the address", param(page, "main") === "3600");

  // Signal grid.
  await page.click("[data-scenario='grid']");
  await settle(page, 2500);
  const grid = await table(page);
  check("the Signal grid tab switches the scenario and the simulation runs", grid.has("Trips completed") && (await page.textContent("#fig2-title")) === "Signal timing", `trips completed: ${grid.get("Trips completed")}`);
  const controlBefore = grid.has("Greens ended: gap-out / max-out");
  await page.selectOption("#p-gridControl", "fixed");
  await settle(page);
  const fixed = await table(page);
  check("the Signal control menu switches actuated to fixed-time", controlBefore && !fixed.has("Greens ended: gap-out / max-out") && param(page, "control") === "fixed", `control=${param(page, "control")}`);
  await page.click("#play");

  // An address with parameters is read back on load.
  await page.goto(`${base}?scenario=ring&density=40&seed=7&paused=1`, { waitUntil: "load" });
  await page.waitForSelector("body[data-ready='1']");
  const loaded = await table(page);
  check("parameters in the address are applied on load", (loaded.get("Density") ?? "").startsWith("40.0") && (await page.textContent("#meta-seed")) === "7", `density ${loaded.get("Density")}, seed ${await page.textContent("#meta-seed")}`);

  // Added in the wave-2 review: both addresses used to leave a blank page and a TypeError.
  await page.goto(`${base}?scenario=ring&lanes=2.5&paused=1`, { waitUntil: "load" });
  await page.waitForSelector("body[data-ready='1']");
  check("a fractional lane count in the address is rounded (2.5 to 3 lanes)", param(page, "lanes") === "3" && (await table(page)).has("Lane changes, last 5 min"), `lanes=${param(page, "lanes")}`);
  await page.goto(`${base}?scenario=ring&mix=mixed&length=300&density=140&seed=748&paused=1`, { waitUntil: "load" });
  await page.waitForSelector("body[data-ready='1']");
  const fallback = (await page.textContent("#caption-plan")) ?? "";
  check(
    "an address whose ring cannot be built (seed 748 draws too many trucks) falls back to the defaults",
    fallback.startsWith("Could not build this scenario") && param(page, "length") === "2000" && param(page, "seed") === "1",
    fallback.slice(0, 90),
  );

  check("no console errors or uncaught exceptions", errors.length === 0, errors.join(" | "));
} catch (err) {
  failed++;
  console.log(`FAIL  ${err instanceof Error ? err.message : String(err)}`);
} finally {
  await browser?.close();
  await new Promise<void>((resolve) => server.close(() => resolve()));
}
console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
