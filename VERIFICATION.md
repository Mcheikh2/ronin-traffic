# Verification of Ronin Traffic (E02)

| | |
| :--- | :--- |
| Reviewer | verify agent, wave 2 (independent; did not build the project) |
| Date | 2026-12-25 |
| Delivered state reviewed | commit `d16c1dd`, version 0.1.0 |
| State after the review | commit `e61c3b3` (code, docs, release source) plus the commit that adds this file; version 0.1.1 |
| Verdict | **verified-with-issues** |

## Summary

The builder's claims held up. A fresh clone installed, type-checked and passed every test; the
demo served all of its pages; two full experiment runs reproduced every result file byte for byte
(only timings differ); all ten screenshots are real captures that match their captions; every
parameter and value the project quotes from the two papers is quoted correctly; the release
artifacts check out.

The review found three bugs and three wrong or incomplete statements, and fixed all of them:

- An address with a fractional whole-number value (`?scenario=ring&lanes=1.5`) blanked the demo.
- An in-range address whose ring cannot be built (`?scenario=ring&mix=mixed&length=300&density=140&seed=748`) also blanked the demo.
- A detector on a ring timed a crossing in the step that wraps about one lap early.
- RESULTS.md said the paper does not describe how its jam speed of "about −15 km/h" was obtained
  and that the cause of the gap was unknown. The paper gives the formula, and its own numbers give
  −14.1 km/h, or −13.8 km/h (the value measured here) with this model's exact jam density.
- DECISIONS.md gave a physically wrong reason for the `max(0, ·)` in the IDM's desired gap.
- The section 5 reading of Webster's delay formula left out the medium-demand gaps.

What remains open is mostly what was never tried: Linux, macOS, the CI workflow, browsers other
than Chrome. The jam-speed explanation is arithmetic, not a measurement. No open issue is above
medium.

## Environment

| Item | Value |
| :--- | :--- |
| Machine | AMD Ryzen 9 7900X (24 logical cores), 63 GiB, shared workstation (other jobs may run) |
| OS | Windows 11 Pro 10.0.26300 (x64); commands run in Git Bash |
| Runtime | Node.js v24.21.0, npm 11.6.2, TypeScript 7.1.2 (from the lockfile) |
| Browser | Chrome 159.0.8154.113, headless, through playwright-core 1.66.1 and the RONIN capture tools |
| Ports | 127.0.0.1:47370 to 47372 only; every server the review started was stopped by its PID |

## 1. The newcomer path (fresh clone of the delivered commit `d16c1dd`)

| Command | Result |
| :--- | :--- |
| `git clone` into a git-ignored scratch folder | OK |
| `npm ci` | added 7 packages in about 2 s, exit 0 |
| `npm run typecheck` | exit 0 |
| `npm test` | **70 passed, 0 failed** (about 0.9 s), as claimed |
| `npm run test:browser` | **21 passed, 0 failed**; the Reset check gave state hash `fdc3a13e` twice, as in the builder's log |
| `npm run demo` | built `dist/` and served `http://127.0.0.1:47370/` |

Server probes with `curl` against that demo server:

- `200` with the right content type and the full security headers (CSP, `nosniff`,
  `no-referrer`, COOP, CORP, `no-store`): `/`, `/results`, `/results/`, `/dist/demo/app.js`,
  `/results/growth.svg`, `/style.css`, the fonts, the favicon and the OFL text.
- `404`, answered at once: Windows device names (`/CON.html`, `/con.txt`, `/NUL.svg`,
  `/aux.css`, `/COM1.txt`, `/LPT1.woff2`, `/dist/CON.js`, `/results/NUL.json`, `CONIN$`,
  `CONOUT$`), a trailing space (`/index.html%20`), a trailing dot, `::$DATA`, `%00`, `/%2e/`,
  encoded traversal, and `/dist/server/serve.js`.
- `200`, which is acceptable: `/INDEX.HTML` (the same file on a case-insensitive file system) and
  `/dist%2Fdemo%2Fapp.js` (decoded inside the `/dist/` mount, not a traversal). Foreign Host
  headers and methods other than GET and HEAD are refused by `tests/server.test.ts`, which passed.

## 2. Experiments and benchmarks, re-run

| Run | Commit | Result |
| :--- | :--- | :--- |
| `npm run experiments` (full) | `d16c1dd` | exit 0, 108.6 s. Every result file is **byte-identical** to the committed one (growth, ring, phantom, lanes, signals, onramp, browser JSON, all SVGs except performance). Only `performance.json`/`.svg`, `run-log.txt` and the timing and commit stamps in RESULTS.md changed. |
| `npm run experiments` (full) | `7827abf` (after the code fixes) | exit 0, 87.2 s; again byte-identical apart from performance. The fixes changed no published number. |
| `npm run bench:browser` | `7827abf` | exit 0, 26.6 s |
| `npm run experiments:quick` | `7c2fe9f` | exit 0, 7 s; wrote only `.scratch/results-quick/`, tracked files untouched, as the README says |
| `npm run bench` | `7c2fe9f` | exit 0, 17 s; rewrote the performance block of RESULTS.md and left an untracked `experiments/results/run-log-partial.txt` (the README now says that the benchmarks rewrite their blocks) |

Performance, ms per 0.25 s step in Node.js (the published column is the builder's run at
`26ab442`):

| Scenario | Published | Review run 1 | Review run 2 | Review run 3 (`npm run bench`) |
| :--- | ---: | ---: | ---: | ---: |
| ring, 1 lane, 30 000 | 0.966 | 1.336 | 0.819 | 0.648 |
| ring, 1 lane, 100 000 | 5.137 | 7.853 | 3.749 | 4.504 |
| ring, 3 lanes + MOBIL, 10 000 | 3.030 | 3.387 | 2.235 | 2.087 |
| ring, 3 lanes + MOBIL, 30 000 | 11.797 | 17.807 | 9.569 | 7.779 |
| ring, 3 lanes + MOBIL, 100 000 | 73.745 | 85.916 | 74.624 | 57.680 |
| grid 20 x 20, actuated | 0.285 | 0.296 | 0.295 | 0.217 |

In the browser (review run at `7827abf`; step plus draw, ms per frame): one lane 30 000: 6.20
(published 5.70), 100 000: 22.05 (published 23.05; draw alone 16.75 against 18.50). Three
lanes 10 000: 4.95 (published 5.70), 30 000: **14.90** (published 20.85). So in this run 30 000
three-lane vehicles fitted a 60 Hz frame, and in the builder's run they did not. The README already
says the figures come from one shared machine and vary. "About 49 times faster than real time" at
100 000 vehicles is true of the published run; the slowest review run gives 32 times.

The demo's `t` parameter fast-forwards synchronously at load. Measured with `shot-web` (whole
command: Chrome start, load, fast-forward, capture): screenshot 01's address 2.4 s; a 6 km
three-lane mixed ring at 40 veh/km/lane with `t=14400` 9.6 s; the same ring with identical cars
at 140 veh/km/lane (2520 vehicles) 32.0 s, during which the page does not respond.

The three examples were run directly in a fresh clone of `7c2fe9f`: `node examples/ring-road.ts`,
`node examples/signal-grid.ts` and `node examples/custom-road.ts` all exit 0 and print plausible
output (for example: saturation flow 1585 veh/h; actuated control has the lowest delay in the
grid example; smallest gap on the custom road 22.67 m, no collision). `tests/examples.test.ts`
also runs them.

## 3. Claims checked against the papers

Both papers were read in full text (Treiber, Hennecke and Helbing 2000, arXiv
cond-mat/0002177; Kesting, Treiber and Helbing 2007, from the author's site).

- **IDM, Table I:** v0 120 km/h, T 1.6 s, a 0.73 m/s², b 1.67 m/s², s0 2 m, δ 4, length 5 m.
  Matches `IDM_TREIBER_2000`.
- **MOBIL:** T 1.2 s, a 1.5, b 2, s0 2, cars 4 m at 120 km/h, trucks 12 m at 80 km/h, 20 %
  trucks, ±20 % spread of v0, b_safe 4, Δa_th 0.1, dt 0.25 s. Matches the presets. The paper's
  bias of 0.3 m/s² belongs to its asymmetric rules, which the project does not implement. The
  quoted lane-change peaks (about 600 per km and hour for p = 1 and about 1100 for p = 0, at 10 to
  15 veh/km/lane; negligible around 30) are what the paper reports, on a 10 km open road with an
  on-ramp. The project measures a closed ring and says so.
- **Jam outflow and density:** the paper gives Q_out = 1689 veh/h (Fig. 5, T = 1.6 s) and
  ρ_jam = 140 veh/km. Quoted correctly.
- **Jam-front speed:** the paper states v_g = (Q_out − Q_jam) / (ρ_out − ρ_jam) ≈ −15 km/h in
  Sec. II.D, so the builder's sentence that it "does not describe how it was measured" was
  wrong. With the paper's own numbers the formula gives −14.1 km/h, and −13.8 km/h with this
  model's standstill density 1/(s0 + l) = 142.9 veh/km. That is the measured value. To get
  −15 km/h, ρ_out would have to be 27.4 veh/km, where Qe is 1741 veh/h, not 1689. The arithmetic,
  run from the project root with Node.js 24:

```js
// node --input-type=module -e '<this code>'
import { equilibriumCapacity, equilibriumFlow, IDM_TREIBER_2000 as P, jamDensity } from "./src/index.ts";
const qe = (k) => equilibriumFlow(P, k / 1000) * 3600;            // veh/h at k veh/km
let lo = 0.5, hi = equilibriumCapacity(P).densityPerKm;           // free branch: bisection
for (let i = 0; i < 100; i++) { const m = (lo + hi) / 2; if (qe(m) < 1689) lo = m; else hi = m; }
const rhoOut = (lo + hi) / 2;                                      // 20.51 veh/km
console.log(1689 / (rhoOut - 140));                                // -14.13 km/h
console.log(1689 / (rhoOut - jamDensity(P) * 1000));               // -13.80 km/h
console.log(140 - 1689 / 15, qe(140 - 1689 / 15));                 // 27.40 veh/km, 1741 veh/h
```

  Capacity 1742.8 veh/h at 26.07 veh/km; linearly unstable from 20.42 to 142.86 veh/km. The
  pattern estimator in section 2 shifts 10 m bins over 60 s, so it reports only multiples of
  0.6 km/h. A direct measurement of the fronts is still to be done (open issue 2).

## 4. Screenshots

Every PNG was opened and looked at.

| File | Real capture | Matches its caption and the current build | Note |
| :--- | :---: | :---: | :--- |
| `01-ring-demo.png` | yes | yes | State hash `e7ebe096` at step 6000 is reproduced in Node.js with the same settings, so Node and Chrome agree. In that run the first vehicle falls below 1 m/s at 17.9 min, 65 % of the steps between 20 and 25 min have a vehicle below 1 m/s, and the slowest vehicle at 25 min is at 3.8 km/h: "stop-and-go waves" is fair. |
| `02-onramp-demo.png` | yes | yes | Congestion upstream of the merge. The 0.1.1 demo served from the release zip shows the same view and the same state hash (`2a840d23` at step 6000). |
| `03-grid-demo.png` | yes | yes | |
| `04-ring-three-lanes.png` | yes | yes | Trucks drawn as thicker ticks. |
| `05-results-page.png` | yes | yes | Chart drawn from `growth.svg` (measured). |
| `06-phantom-jam-chart.png` | yes | yes | Measured data. |
| `07-signals-chart.png` | yes | yes | Measured data, lock-up note visible. |
| `08-experiments-run.png` | yes (rendered from the log, labelled "captured output") | yes | The run of `26ab442` that produced RESULTS.md. |
| `09-tests.png` | yes (from the log) | re-rendered | The builder's picture showed 70 tests (true for 0.1.0); re-rendered in the review from the review's run of 0.1.1: 71 passed. |
| `10-browser-check.png` | yes (from the log) | re-rendered | The builder's picture showed 21 checks; re-rendered from the review's run: 23 passed. |
| `review-tests.png` | yes, new | yes | `npm test` run live by termshot: 71 passed, exit 0. |
| `review-bad-address-fallback.png` | yes, new | yes | The address that used to blank the page now opens the default ring with the reason in the caption. |
| `review-fractional-lanes.png` | yes, new | yes | `lanes=1.5` is rounded to 2 lanes; two-lane ring after 10 minutes. |

The commands for every capture are in `docs/screenshots/README.md`. No capture reported a console
error.

## 5. Code, architecture, security, licences, design

- **Code and architecture.** Small, readable modules in `src/` that match ARCHITECTURE.md. The
  library has no runtime dependencies, takes its randomness only from the seeded `Rng`, and has a
  test that it never calls `Math.random` or reads the clock. The demo, the experiments and the
  examples use the same code. The ballistic update, the deceleration floor and the gap guard are
  documented.
- **Measurement.** Detector crossing times are interpolated linearly within a step, which is
  exact only at constant speed (open issue 4). The wrap bug was in this code (section 6).
- **Security.** The server binds to 127.0.0.1 only, inside the project's port block, and answers
  only GET and HEAD. It checks the Host header (DNS rebinding), serves only whitelisted folders
  and extensions, never lists directories, and sends a strict CSP. The SVG charts carry no inline
  styles, so the CSP does not break them. Nothing in the demo talks to the network. No secrets.
- **Dependencies and licences.** `THIRD_PARTY_NOTICES.md` matches the installed packages'
  metadata: typescript 7.1.2 and @typescript/typescript-win32-x64 7.1.2 (Apache-2.0), @types/node
  24.19.5 and undici-types 7.24.6 (MIT), @fontsource/fira-sans and fira-mono 6.0.0 (OFL-1.1, the
  licence text ships next to the fonts), playwright-core 1.66.1 (Apache-2.0). All of them are
  development dependencies. The lockfile lists the TypeScript binaries for every platform, so
  `npm ci` should work on the CI's Linux and macOS runners, but that was not run.
- **Open-source files.** README, LICENSE (Apache-2.0), CONTRIBUTING, CODE_OF_CONDUCT (Contributor
  Covenant 2.1, contact through the issue tracker), SECURITY, CHANGELOG, ROADMAP, ARCHITECTURE,
  THIRD_PARTY_NOTICES, issue and pull-request templates, a CI workflow, `docs/` and examples: all
  present.
- **Design.** The demo and the results page follow the engineering-report direction
  consistently: white page, black rules, one red speed ramp, Fira Sans and Fira Mono, numbered
  figures with captions, units on every axis and readout. Two nits: the random seed appears twice
  in the panel (a readout and an input), and at 1440 px the footer breaks "Apache-2.0" at its
  hyphen.

## 6. Defects found and fixed

| # | Defect | How it was shown | Fix | Commit |
| :--- | :--- | :--- | :--- | :--- |
| 1 | `?scenario=ring&lanes=1.5` and `?scenario=grid&size=2.5` left a blank page with an uncaught `TypeError: Cannot read properties of undefined (reading 'kind')`; the panel showed "Lanes 2" while the network builder received 1.5 | headless Chrome capture and page error | whole-number fields are rounded when read from the address (`demo/app.ts`, `clampField`) | `7827abf` |
| 2 | The in-range address `?scenario=ring&mix=mixed&length=300&density=140&seed=748` blanked the page the same way. Of seeds 1 to 3000, seeds 748, 1030, 2362 and 2655 fail: "too many vehicles for a 300 m ring: no room left between them". | scan of seeds in Node.js, then Chrome | `rebuild()` reports failure; at load the page falls back to the scenario's defaults and keeps the reason in the caption | `7827abf` |
| 3 | On a ring, a detector crossing in the step that wraps past the end of the road was timed `L / v` too early (one lap). It affected `LoopDetector.lastCrossing` and custom lane observers on rings; no scenario, experiment or demo view puts a detector on a ring. | new test in `tests/ring.test.ts`: it **failed on `d16c1dd`** and passes now | the interpolation uses `p + L − xOld` for the wrapped case (`src/simulation.ts`) | `7827abf` |
| 4 | Doc comment of `SignalController.update` said "the time at the end of the coming step"; `Simulation.step()` passes the time at its start | reading the code | comment corrected (`src/signals.ts`) | `7827abf` |
| 5 | RESULTS.md (and README, ROADMAP, manifest): the paper "does not describe how it was measured", "cause not found" | the paper's Sec. II.D | reviewer's note with the arithmetic; tables and limitations reworded; generated blocks unchanged | `7c2fe9f` |
| 6 | DECISIONS.md: without `max(0, ·)` "the follower accelerates harder than its free-road acceleration". The IDM cannot do that, because its interaction term is never positive. The real effect is a weaker braking term, and then braking although the leader pulls away. EXPLANATION.md said "pull the follower forward". | algebra | both corrected, with the threshold 2T√(ab) (3.5 m/s for Table I) | `7c2fe9f` |
| 7 | RESULTS.md section 5 reading gave only the low-demand gaps to Webster's formula | the table above it | adds that Webster-timed plans are 15 and 20 s above the formula at 500 / 300 and 450 / 450 veh/h | `7c2fe9f` |
| 8 | README did not say that `npm run bench` and `npm run bench:browser` rewrite tracked files | running them in a clone | one paragraph in the README | `e61c3b3` |

The review added two browser checks: a fractional lane count, and a ring that cannot be built. It
also bumped the version to 0.1.1, added a CHANGELOG entry, regenerated the test logs, re-rendered
screenshots 09 and 10, and added three review screenshots. Decisions taken are recorded at the
end of `docs/DECISIONS.md`.

## 7. After the fixes

| Command | Where | Result |
| :--- | :--- | :--- |
| `npm run typecheck` | project, `7827abf` | exit 0 |
| `npm test` | project, `7827abf` | 71 passed, 0 failed |
| `npm run test:browser` | project, `7827abf` | 23 passed, 0 failed |
| `npm test > tests/last-run.txt` | project, 0.1.1 | 71 passed, 0 failed, 0.72 s |
| `npm run test:browser > tests/last-browser-run.txt` | project, 0.1.1 | 23 passed, 0 failed; Reset hash `fdc3a13e` twice |
| fresh clone, `npm ci`, `npm run typecheck`, `npm test` | `7c2fe9f` | 7 packages; exit 0; **71 passed, 0 failed** |
| `npm ci && npm run release -- --out ../../builds/ronin-traffic` | clean tree, `7c2fe9f` | exit 0; the script removed the stale 0.1.0 files |
| `npm run release -- --out ../../builds/ronin-traffic` | clean tree, `e61c3b3` (same `node_modules`) | exit 0: `ronin-traffic-0.1.1.tgz` (46,847 bytes), `ronin-traffic-demo-0.1.1.zip` (397,881 bytes), LICENSE, THIRD_PARTY_NOTICES.md, SHA256SUMS.txt, BUILD.txt |
| `sha256sum -c SHA256SUMS.txt` | `builds/ronin-traffic/` | all four OK (tgz `dfad40ff…`, zip `c9027c7f…`) |
| `npm install --offline <tgz>` into an empty folder, then the same seeded runs through the package and through `src/index.ts` | scratch | identical: ring `67676adb`, actuated grid `771ae687`, three-lane mixed ring `5b51a6ff`, saturation flow 1584.6 veh/h |
| unzip the demo zip; compare every file | scratch | 59 files; the 58 other than the generated `RUN.txt` are byte-identical to commit `e61c3b3` or to the `dist/` built from it; LICENSE and THIRD_PARTY_NOTICES.md are inside both artifacts |
| `node server/serve.ts --port 47372` in the unzipped demo; `curl` and `shot-web` | scratch | pages, scripts, charts and fonts `200`; the fallback address, the on-ramp view and the results page captured with no console errors |

The builder's 0.1.0 artifacts had also passed `sha256sum -c` before they were replaced.

## 8. Open issues

| # | Severity | Issue |
| :--- | :--- | :--- |
| 1 | medium | Linux and macOS were never run, and neither was the CI workflow `.github/workflows/ci.yml`. The README lists Windows, macOS and Linux, and says that only Windows 11 was tested. |
| 2 | low | The jam-speed gap is explained by arithmetic on the paper's formula, not by a measurement. The pattern estimator resolves only 0.6 km/h; the fronts should be measured vehicle by vehicle (ROADMAP). |
| 3 | low | `t` in the demo address fast-forwards synchronously at load. Up to 4 simulated hours on a 6 km three-lane ring blocked the page for about 30 s (measured, section 2). |
| 4 | low | Detector crossing times are interpolated linearly within a 0.25 s step, which is exact only at constant speed. This slightly affects headway-based numbers such as the saturation flow, and was not quantified. |
| 5 | low | Performance varies a lot between runs on the shared machine (100 000 one-lane vehicles: 3.7 to 7.9 ms per step; 30 000 three-lane: 7.8 to 19.0 ms across the five recorded runs, the builder's two included), so "fits a 60 Hz frame" at 30 000 lane-changing vehicles can go either way. |
| 6 | low | Only Chrome 159 at device pixel ratio 1 was tried. Firefox, Safari, high-DPI screens, keyboard-only use and screen readers were not. |
| 7 | low | The lane-change comparison uses a closed ring, not the paper's open road, so only the shape of the curve is compared (documented). |
| 8 | low | Nits: the seed shows both as a readout and an input; the footer breaks "Apache-2.0" at the hyphen at 1440 px; `npm run bench` leaves an untracked `experiments/results/run-log-partial.txt`. |

## 9. Verdict

**verified-with-issues.** The build, the tests, the demo, the experiments and the screenshots
reproduce, and the published numbers are regenerated exactly. The three bugs and the wrong
statements found in the review are fixed and covered by tests or documented arithmetic. The
release in `builds/ronin-traffic/` was rebuilt from the final source and checked. What remains is
untested platforms, the unrun CI, and small usability and measurement points, none above medium.

Scratch work (paper text extraction, small check scripts, logs and clones in `.scratch/review/`)
was deleted at the end of the review. The one script whose result is quoted is reproduced in
section 3.
