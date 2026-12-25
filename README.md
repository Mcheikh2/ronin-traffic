# Ronin Traffic

Microscopic traffic simulation in TypeScript: the Intelligent Driver Model for car following,
MOBIL for lane changes, a ring road, an on-ramp merge and a grid of signalised intersections with
fixed-time and actuated control. Every result is measured by a script, with fixed seeds, and
compared with the published behaviour of the models.

![The ring-road view of the demo: stop-and-go waves on a 2 km ring at 35 veh/km](docs/screenshots/01-ring-demo.png)

*The demo after 25 simulated minutes on a 2 km ring at 35 veh/km. Each tick is one vehicle,
shaded by speed. A 0.5 m/s disturbance has grown into two stop-and-go waves (dense dark ticks)
that move backwards through the traffic; the time-space diagram on the right shows them as dark
bands.*

Experiment E02 of RONIN Labs. Status: a working library, demo and experiment suite at version
0.1.1, checked by an independent review ([VERIFICATION.md](VERIFICATION.md)); see
[Known limitations](#known-limitations).

## What, why and for whom

**What.** A dependency-free library (`src/`) that runs the same code in Node.js and in the
browser; a browser demo with live parameters; and experiment scripts that regenerate every table
and chart in [docs/RESULTS.md](docs/RESULTS.md) with one command.

**Why.** Car-following models are easy to write and easy to get subtly wrong: the update scheme,
the time step and the measurement method all change the numbers. The well-known browser demos of
these models are applications, not libraries, and do not publish seeded, regenerable results. This
project checks itself against things that can be computed or have been published:

- the growth rate of small perturbations against the exact linear theory (within 3.3 % at a
  0.1 s step);
- the jam outflow of Treiber, Hennecke and Helbing (2000): 1683-1691 veh/h here against 1689 in
  the paper;
- the lane-change rate of Kesting, Treiber and Helbing (2007): peak 627 per km and hour for
  politeness 1, against about 600;
- fixed-time against actuated signals on a 3 x 3 grid, 5 seeds per point, including the runs in
  which the grid locked up.

It also reports where it does not match: the jam front moves at −13.0 to −13.8 km/h here against
"about −15 km/h" in the paper. The paper's own formula and numbers give −14.1 km/h, and −13.8 km/h
with this model's jam density ([RESULTS.md, section 2](docs/RESULTS.md#2-stability-diagram-and-fundamental-diagram-on-a-ring)).

**For whom.** Students and teachers of traffic flow who want to see and change the mechanisms;
developers who need plausible vehicle traffic in a game or a visualisation; researchers who want
a small, readable baseline to test an idea before moving to a full simulator such as SUMO.

## Screenshots

| | |
| :---: | :---: |
| ![On-ramp merge](docs/screenshots/02-onramp-demo.png) | ![Signal grid](docs/screenshots/03-grid-demo.png) |
| On-ramp merge at 3600 + 600 veh/h: congestion grows upstream of the merge | 3 x 3 signal grid with actuated control: signal timing and cumulative counts |
| ![Three-lane ring with trucks](docs/screenshots/04-ring-three-lanes.png) | ![Results page](docs/screenshots/05-results-page.png) |
| Three lanes, 20 % trucks (thicker ticks), MOBIL lane changes | Measured results: growth of perturbations against linear theory |
| ![Phantom jam chart](docs/screenshots/06-phantom-jam-chart.png) | ![Signal comparison chart](docs/screenshots/07-signals-chart.png) |
| A phantom jam grows from a 0.1 m/s disturbance (measured) | Fixed-time against actuated control on the grid (measured) |

![The experiment run in a terminal](docs/screenshots/08-experiments-run.png)

| | |
| :---: | :---: |
| ![The test run](docs/screenshots/09-tests.png) | ![The browser check of the demo](docs/screenshots/10-browser-check.png) |
| `npm test`: 71 tests | `npm run test:browser`: the demo's controls driven in headless Chrome, 23 checks |

All screenshots and the commands that made them are listed in
[docs/screenshots/README.md](docs/screenshots/README.md).

## Install

Requirements: [Node.js](https://nodejs.org/) 24 or newer (the sources are TypeScript run directly
by Node's type stripping) and npm. No other system software is needed; the optional browser
benchmark and browser check (`npm run bench:browser`, `npm run test:browser`) also need Google Chrome.

```sh
git clone <repository-url> ronin-traffic
cd ronin-traffic
npm ci
```

## Launch the demo

```sh
npm run demo
```

This builds the browser code into `dist/` and starts a local server. Open
<http://127.0.0.1:47370/>. The server listens on 127.0.0.1 only. To use another port in the range
47370-47379: `npm run demo -- --port 47371` (or set `RONIN_TRAFFIC_PORT`). Stop it with Ctrl+C.

In the page: choose a scenario at the top, change parameters on the left (driver and lane-change
parameters apply at once; scenario changes rebuild the network), and use Run, Step, Reset and
"Brake one vehicle". Keys: space runs or pauses, `.` steps, `r` resets. The second page,
"Measured results", shows the charts from the last experiment run.

## Run the tests and the experiments

```sh
npm test                    # 71 tests: models, determinism, server boundaries, examples
npm run typecheck
npm run experiments         # regenerates docs/RESULTS.md and experiments/results/ (about 2 min)
npm run experiments:quick   # smoke test into .scratch/results-quick/, RESULTS.md untouched
npm run bench               # Node.js performance only
npm run bench:browser       # browser benchmark in headless Chrome (uses CHROME_PATH or installed Chrome)
npm run test:browser        # drives the demo's controls in headless Chrome: 23 checks, same Chrome rule
npm run release             # npm package + demo zip into release/ (refuses uncommitted changes)
```

`npm run bench` and `npm run bench:browser` rewrite their own blocks of `docs/RESULTS.md`
(section 7) and their files in `experiments/results/`, stamped with the commit and the command;
the rest of RESULTS.md is left as it was.

## Use the library

```ts
import { ringRoad, signalGrid, measureSaturationFlow, tripDelay } from "ronin-traffic";

// A phantom jam: 70 vehicles on a 2 km ring, one of them 0.1 m/s slow at the start.
const ring = ringRoad({ length: 2000, densityPerKm: 35, seed: 1, speedDrop: 0.1 });
ring.sim.run(20 * 60);                                   // 20 simulated minutes
const lane = ring.link.lanes[0]!;
console.log(Math.min(...lane.vehicles.map((v) => v.v))); // slowest speed, m/s
console.log(ring.sim.stateHash());                       // same seed, same hash

// Fixed-time against actuated signals.
const saturationFlow = measureSaturationFlow().flowPerHour;
for (const control of ["fixed", "webster", "actuated"] as const) {
  const grid = signalGrid({ control, horizontalInflow: 450, verticalInflow: 450, saturationFlow, seed: 1 });
  grid.sim.run(3600);
  const delays = grid.sim.trips.map(tripDelay);
  console.log(control, delays.reduce((a, b) => a + b, 0) / delays.length);
}
```

Inside this repository, import from `./src/index.ts` instead of `ronin-traffic`, as the
[examples](examples/) do (`node examples/ring-road.ts`, `node examples/signal-grid.ts`,
`node examples/custom-road.ts`). The package build (`npm run build`) emits `dist/src` with type
declarations.

### API overview

| Area | Exports |
| :--- | :--- |
| Scenarios | `ringRoad`, `onRampMerge`, `signalGrid`, `uniformMix`, `carTruckMix` |
| Simulation | `Simulation` (`step`, `run`, `addLink`, `addSource`, `addVehicle`, `addDetector`, `addController`, `brake`, `stateHash`, `minimumGap`, `trips`, `stats`, `onLaneChange`), `Source`, `Link`, `Lane`, `Vehicle`, `LoopDetector`, `tripDelay` |
| Car following | `idmAcceleration`, `desiredGap`, `IDM_TREIBER_2000`, `IDM_KESTING_2007_CAR`, `IDM_KESTING_2007_TRUCK`, `IDM_URBAN`, `validateDriverParams` |
| Lane changing | `mobilIncentive`, `mobilSafe`, `MOBIL_DEFAULT` |
| Signals | `FixedTimeController`, `ActuatedController`, `ACTUATED_DEFAULT`, `webster`, `measureSaturationFlow` |
| Analysis | `equilibriumSpeed`, `equilibriumFlow`, `equilibriumDiagram`, `equilibriumCapacity`, `jamDensity`, `linearCoefficients`, `isStringStable`, `stringStabilityMargin`, `unstableDensityRanges`, `ringGrowthRate` |
| Randomness | `Rng` (seeded, with `fork()`) |

Most exports carry a doc comment in `src/`. Units are SI inside the library (m, s, m/s, m/s²);
densities are vehicles per metre per lane in function arguments unless the name says `PerKm`.
How the models and measurements work is explained in [docs/EXPLANATION.md](docs/EXPLANATION.md);
how the code is organised in [ARCHITECTURE.md](ARCHITECTURE.md).

## Configuration

- **Demo URL.** Every control is a query parameter, so a link reproduces a view:
  `scenario` (`ring`, `onramp`, `grid`); ring: `density` (5-140 veh/km/lane), `length` (300-6000 m),
  `lanes` (1-3), `mix` (`identical`, `mixed`), `disturbance` (0-5 m/s); on-ramp: `main`
  (0-4400 veh/h), `ramp` (0-1500 veh/h); grid: `control` (`fixed`, `webster`, `actuated`), `ew` and
  `ns` (0-1000 veh/h per entry), `turn` (0-0.5), `size` (2-6); driver: `v0` (km/h), `T`, `a`, `b`,
  `s0`, `delta`; lane changes: `p`, `dath`, `bsafe`; `seed`; playback: `speed` (1, 5, 20, 60 or
  200 times real time), `t` (fast-forward to this many simulated seconds, at most 4 h), `paused=1`.
  Out-of-range values are clamped, and the whole-number fields (`density`, `length`, `lanes`,
  `main`, `ramp`, `ew`, `ns`, `size`, `v0`, `delta`, `seed`) are rounded. An address whose
  network cannot be built (for example a short, dense, mixed ring whose trucks leave no room)
  opens the scenario's default settings instead and says why in the caption. Example:
  `http://127.0.0.1:47370/?scenario=grid&control=actuated&ew=600&ns=600&t=900`.
- **Server.** `--port <47370-47379>` or `RONIN_TRAFFIC_PORT`.
- **Experiments.** `--quick` and `--only <ids>` (`growth`, `ring`, `phantom`, `lanes`, `signals`,
  `onramp`, `performance`); the browser benchmark takes `--port`, `--sizes` and `--frames`.
- **Library.** `SimulationOptions`: `dt` (default 0.25 s), `seed`, `laneChangeCooldown` (3 s),
  `amberDecel` (3 m/s²), `recordTrips`, `lookAhead` (250 m); scenario functions document their own
  options.

## Supported platforms and system requirements

- Node.js 24 or newer on Windows, macOS or Linux. Tested on Windows 11 with Node.js 24.21; the CI
  workflow for Linux, macOS and Windows is included but has not been run yet.
- The demo needs a current browser with ES modules and Canvas 2D; it was captured and benchmarked
  in Chrome 159.
- About 60 MB of disk for the development dependencies (`node_modules`). The full experiment run
  takes about two minutes on an AMD Ryzen 9 7900X; its memory use was not measured.

## Measured results

The full tables, methods, seeds, configurations and the machine are in
[docs/RESULTS.md](docs/RESULTS.md); a summary:

| Behaviour | Published | Measured here |
| :--- | :--- | :--- |
| Jam outflow, IDM Table I | 1689 veh/h | 1683-1691 veh/h |
| Jam density | 140 veh/km | 142.3 veh/km |
| Jam front velocity | about −15 km/h (the paper's own formula and numbers give −14.1) | −13.0 to −13.8 km/h (−13.8 is that formula with this model's jam density, 142.9 veh/km) |
| MOBIL lane-change peak, p = 1 / p = 0 | about 600 / 1100 per km and hour | 627 / 1586 (closed ring, not the paper's open road) |
| Perturbation growth against linear theory | exact | within 3.3 % at dt 0.1 s, up to 18 % at 0.25 s |
| Grid, below saturation | (no reference) | actuated control has the lowest delay up to 600 veh/h per entry |
| Grid, oversaturated | (no reference) | Webster-timed control carries the most; actuated runs locked up in 1 of 5 (750) and 2 of 5 (900 veh/h per entry) |
| One step, 100 000 vehicles, one lane | about 10⁵ vehicles in real time (2000, 433 MHz) | 5.1 ms per 0.25 s step in Node.js (3.7 and 7.9 ms in the review's two reruns; shared machine) |

## Known limitations

- **Two papers, two qualitative matches, one gap explained only on paper.** The jam front moves
  8-13 % slower than the paper's "about −15 km/h", but the paper's own formula and numbers give
  −14.1 km/h, and −13.8 km/h with this model's jam density. That explanation is arithmetic, not a
  rerun of the paper's procedure. The lane-change comparison uses a closed ring, not the paper's
  open road, so only the shape is compared.
- **Simplified junctions.** Intersections are points with two non-conflicting phases on one-way
  streets: no left turns across traffic, no pedestrians, no blocking of the box. Signals are not
  coordinated (all offsets zero).
- **Actuated control is presence-mode only**, with one detector per approach and no spillback
  detection; under oversaturation it can lock the grid up.
- **Symmetric MOBIL only**; no "keep right" rule, no cooperative merging beyond politeness.
- **Vehicles cannot enter a full network**; they queue at the entry without a length.
- **The time step matters at high density**: at the default 0.25 s, perturbations grow up to 18 %
  faster than theory at 120 veh/km.
- **Not calibrated to real data.** Parameters come from the papers or are round values; nothing
  here predicts a real road.
- **Determinism is per JavaScript engine version.** Same seed and Node.js version give the same
  states; another engine may differ in the last bits of `Math.pow` and `Math.exp`.
- **The demo draws on the main thread**; at 100 000 vehicles on one lane, drawing alone took
  18.5 ms in the published run, more than a 60 Hz frame (RESULTS.md, section 7).
- **Performance figures come from one shared workstation** and vary between runs.

## Future research opportunities

- Confirm the explanation of the jam-speed gap with a direct measurement of the jam fronts
  (vehicle by vehicle, finer than the pattern estimator's 0.6 km/h steps).
- Repeat the lane-change measurement on an open road with an on-ramp, as in the paper, and with
  the asymmetric rules.
- Spillback-aware actuation and max-pressure control, measured against the gridlock seen here.
- Green-wave offsets on the grid and their interaction with actuated control.
- Other car-following models (Gipps, adaptive cruise control) behind the same interface, each
  with the same linear-stability check, and mixed human/automated traffic.
- Calibration against trajectory data such as the NGSIM datasets.

See also [ROADMAP.md](ROADMAP.md).

## How to contribute

Read [CONTRIBUTING.md](CONTRIBUTING.md). In short: open an issue first for anything larger than a
fix, keep the library free of runtime dependencies, add tests, keep runs deterministic, and when
simulation output changes, regenerate `docs/RESULTS.md` with `npm run experiments` in the same
pull request. Everyone taking part follows the [Code of Conduct](CODE_OF_CONDUCT.md). Security
reports: see [SECURITY.md](SECURITY.md).

## References

Models and methods:

1. M. Treiber, A. Hennecke, D. Helbing. *Congested traffic states in empirical observations and
   microscopic simulations.* Physical Review E 62, 1805-1824 (2000).
   <https://doi.org/10.1103/PhysRevE.62.1805>; preprint <https://arxiv.org/abs/cond-mat/0002177>
2. A. Kesting, M. Treiber, D. Helbing. *General lane-changing model MOBIL for car-following
   models.* Transportation Research Record 1999, 86-94 (2007).
   <https://doi.org/10.3141/1999-10>; preprint <https://mtreiber.de/publications/MOBIL_TRB.pdf>
3. M. Treiber, V. Kanagaraj. *Comparing numerical integration schemes for time-continuous
   car-following models.* Physica A 419, 183-195 (2015). Search:
   <https://scholar.google.com/scholar?q=%22Comparing+numerical+integration+schemes+for+time-continuous+car-following+models%22>
4. R. E. Wilson, J. A. Ward. *Car-following models: fifty years of linear stability analysis - a
   mathematical perspective.* Transportation Planning and Technology 34 (2011). Search:
   <https://scholar.google.com/scholar?q=%22Car-following+models%3A+fifty+years+of+linear+stability+analysis%22>
5. F. V. Webster. *Traffic signal settings.* Road Research Technical Paper No. 39, Road Research
   Laboratory, London (1958). Search:
   <https://scholar.google.com/scholar?q=Webster+1958+%22Traffic+signal+settings%22>
6. T. Urbanik et al. *Signal Timing Manual, Second Edition.* NCHRP Report 812, Transportation
   Research Board (2015). <https://www.trb.org/Publications/Blurbs/173121.aspx>;
   <https://nap.nationalacademies.org/read/22097/chapter/4>
7. L. C. Edie. *Discussion of traffic stream measurements and definitions.* Proceedings of the
   Second International Symposium on the Theory of Traffic Flow, Paris (1963). Search:
   <https://scholar.google.com/scholar?q=Edie+%22Discussion+of+traffic+stream+measurements+and+definitions%22>

Prior work this project learned from (no code was copied):

- traffic-simulation.de / MovSim, the IDM authors' own browser demonstrations (GPL-3.0):
  <https://github.com/movsim/traffic-simulation-de>
- Eclipse SUMO, a full microscopic simulator (EPL-2.0 or GPL-2.0-or-later):
  <https://github.com/eclipse-sumo/sumo>
- CityFlow, a simulator for reinforcement-learning signal control (Apache-2.0):
  <https://github.com/cityflow-project/CityFlow>
- RoadTrafficSimulator, a browser simulator with IDM and MOBIL (MIT):
  <https://github.com/volkhin/RoadTrafficSimulator>

Links marked "Search" point to a scholarly search for the exact title, because the direct link
was not checked while writing this README.

## Licence

Apache License 2.0, see [LICENSE](LICENSE). The bundled Fira Sans and Fira Mono fonts are under
the SIL Open Font License 1.1; all third-party components are listed in
[THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).
