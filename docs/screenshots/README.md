# Screenshots

All images were captured on 2026-12-25 on Windows 11 with the RONIN Labs capture tools (headless
Chrome through Playwright for web pages; a terminal renderer for command output). The demo server
was started with `npm run demo` (127.0.0.1:47370). In the commands, `$RONIN_ROOT` is the folder
that holds the shared `tools/` directory. Every demo view is reproducible: the URL holds the
scenario, all parameters, the seed and the simulated time.

| File | What it shows | Command |
| :--- | :--- | :--- |
| `01-ring-demo.png` | The demo, ring road at 35 veh/km after 25 simulated minutes (seed 1, paused): stop-and-go waves in the plan view, dark backward-moving bands in the time-space diagram, sections along the fundamental diagram, measurement table. | `node "$RONIN_ROOT/tools/shot-web.mjs" --url "http://127.0.0.1:47370/?scenario=ring&density=35&t=1500&seed=1&paused=1" --out docs/screenshots/01-ring-demo.png --width 1440 --height 900 --wait-for "body[data-ready='1']"` |
| `02-onramp-demo.png` | On-ramp merge at 3600 veh/h on the main road and 600 veh/h on the ramp after 25 minutes: the whole section and the enlarged merge, congestion spreading upstream in the time-space diagram. | `node "$RONIN_ROOT/tools/shot-web.mjs" --url "http://127.0.0.1:47370/?scenario=onramp&main=3600&ramp=600&t=1500&seed=1&paused=1" --out docs/screenshots/02-onramp-demo.png --width 1440 --height 900 --wait-for "body[data-ready='1']"` |
| `03-grid-demo.png` | 3 x 3 signal grid with actuated control, 450 / 300 veh/h per entry, after 15 minutes: stop bars (thick = red), signal timing of the top row of junctions, cumulative arrivals and departures. | `node "$RONIN_ROOT/tools/shot-web.mjs" --url "http://127.0.0.1:47370/?scenario=grid&control=actuated&ew=450&ns=300&t=900&seed=1&paused=1" --out docs/screenshots/03-grid-demo.png --width 1440 --height 900 --wait-for "body[data-ready='1']"` |
| `04-ring-three-lanes.png` | A 3 km three-lane ring with 20 % trucks (thicker ticks) at 25 veh/km/lane after 15 minutes, with the MOBIL panel and the lane-change rate. | `node "$RONIN_ROOT/tools/shot-web.mjs" --url "http://127.0.0.1:47370/?scenario=ring&lanes=3&mix=mixed&density=25&length=3000&t=900&seed=1&paused=1" --out docs/screenshots/04-ring-three-lanes.png --width 1440 --height 900 --wait-for "body[data-ready='1']"` |
| `05-results-page.png` | The "Measured results" page: growth of a tiny perturbation against linear stability theory (measured data from `experiments/results/growth.svg`). | `node "$RONIN_ROOT/tools/shot-web.mjs" --url "http://127.0.0.1:47370/results" --steps <steps.json> --width 1440 --height 900`, first `shot` step after `wait-for svg.chart` |
| `06-phantom-jam-chart.png` | The phantom-jam chart (measured): speed field and trajectories on a 2 km ring at 35 veh/km over 40 minutes. | same command, step: scroll to the third figure, then `shot` |
| `07-signals-chart.png` | The signal comparison (measured): delay, stops and throughput of fixed-time, Webster-timed and actuated control on the 3 x 3 grid, 5 seeds per point, with the lock-up note; the on-ramp chart begins below it. | same command, step: scroll to the fifth figure, then `shot` |
| `08-experiments-run.png` | The terminal log of the full experiment run that produced docs/RESULTS.md (`experiments/results/run-log.txt`). | `node "$RONIN_ROOT/tools/termshot.mjs" --out docs/screenshots/08-experiments-run.png --input experiments/results/run-log.txt --label "npm run experiments" --exit-code 0 --title "Ronin Traffic: experiment run"` |
| `09-tests.png` | The terminal log of the final test run (`tests/last-run.txt`): 71 tests passed, version 0.1.1 (13 lines trimmed in the picture). Re-rendered in the review from the review's run; the builder's 0.1.0 picture showed 70. | `node "$RONIN_ROOT/tools/termshot.mjs" --out docs/screenshots/09-tests.png --input tests/last-run.txt --label "npm test" --exit-code 0 --title "Ronin Traffic: unit, determinism, server and example tests"` |
| `10-browser-check.png` | The terminal log of `npm run test:browser` (`tests/last-browser-run.txt`): 23 checks that drive the demo's buttons, keys, sliders, menus and scenario tabs in headless Chrome, and load two bad addresses. Re-rendered in the review from the review's run; the builder's 0.1.0 picture showed 21. | `node "$RONIN_ROOT/tools/termshot.mjs" --out docs/screenshots/10-browser-check.png --input tests/last-browser-run.txt --label "npm run test:browser" --exit-code 0 --title "Ronin Traffic: demo controls driven in headless Chrome"` |

### Captured in the independent review (2026-12-25, version 0.1.1)

| File | What it shows | Command |
| :--- | :--- | :--- |
| `review-tests.png` | `npm test` run live by the capture tool in the project folder: 71 passed, 0 failed, exit 0 (13 lines trimmed in the picture). | `node "$RONIN_ROOT/tools/termshot.mjs" --out docs/screenshots/review-tests.png --cwd . --title "Ronin Traffic 0.1.1: npm test, run live in the review" -- npm test` |
| `review-bad-address-fallback.png` | An in-range address whose ring cannot be built (300 m, 140 veh/km/lane, mixed traffic, seed 748: the random truck share leaves no room). Before the review this page was blank; now it opens the ring's default settings and the caption under Figure 1 gives the reason. | `node "$RONIN_ROOT/tools/shot-web.mjs" --url "http://127.0.0.1:47370/?scenario=ring&mix=mixed&length=300&density=140&seed=748&paused=1" --out docs/screenshots/review-bad-address-fallback.png --width 1440 --height 900 --wait-for "body[data-ready='1']"` |
| `review-fractional-lanes.png` | The address asks for 1.5 lanes; the page rounds it to 2 and shows a two-lane ring at 25 veh/km/lane after 10 simulated minutes (seed 1, state hash fa394cb9 at step 2400). Before the review this page was blank. | `node "$RONIN_ROOT/tools/shot-web.mjs" --url "http://127.0.0.1:47370/?scenario=ring&lanes=1.5&density=25&t=600&seed=1&paused=1" --out docs/screenshots/review-fractional-lanes.png --width 1440 --height 900 --wait-for "body[data-ready='1']"` |

The two web captures were made with the demo server of the reviewed source (`npm run demo`); both
reported no console errors.

The steps file used for 05 to 07:

```json
[
  {"action": "wait-for", "selector": "svg.chart"},
  {"action": "wait", "ms": 800},
  {"action": "shot", "out": "docs/screenshots/05-results-page.png"},
  {"action": "eval", "js": "window.scrollTo(0, document.querySelectorAll('figure')[2].getBoundingClientRect().top + window.scrollY - 8)"},
  {"action": "wait", "ms": 300},
  {"action": "shot", "out": "docs/screenshots/06-phantom-jam-chart.png"},
  {"action": "eval", "js": "window.scrollTo(0, document.querySelectorAll('figure')[4].getBoundingClientRect().top + window.scrollY - 8)"},
  {"action": "wait", "ms": 300},
  {"action": "shot", "out": "docs/screenshots/07-signals-chart.png"}
]
```

No capture reported a console error.
