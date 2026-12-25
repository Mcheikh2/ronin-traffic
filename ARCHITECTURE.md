# Architecture

Ronin Traffic is a library with three clients. The library (`src/`) simulates; the demo
(`demo/`), the experiments (`experiments/`) and the examples (`examples/`) only call its public
API, exported from `src/index.ts`. A small static server (`server/serve.ts`) serves the demo on
127.0.0.1.

```mermaid
flowchart LR
  subgraph lib["src/ (library: no DOM, no dependencies)"]
    idm["idm.ts<br/>car following"]
    mobil["mobil.ts<br/>lane-change rules"]
    eq["equilibrium.ts<br/>stability.ts<br/>analytic checks"]
    net["network.ts<br/>links, lanes, geometry"]
    sim["simulation.ts<br/>step loop, sources"]
    sig["signals.ts<br/>fixed-time, actuated, Webster"]
    det["detectors.ts<br/>loop detectors"]
    scen["scenarios/<br/>ring, on-ramp, grid, mixes"]
    rng["rng.ts<br/>seeded streams"]
  end
  demo["demo/<br/>browser page, canvas views"]
  exp["experiments/<br/>sweeps, charts, RESULTS.md"]
  ex["examples/"]
  srv["server/serve.ts<br/>127.0.0.1 only"]
  tests["tests/"]
  scen --> sim
  sim --> idm & mobil & net & sig & det & rng
  demo --> scen
  exp --> scen & eq
  ex --> scen
  tests --> lib
  tests --> srv
  srv -. serves .-> demo
```

## Modules

| File | Responsibility |
| :--- | :--- |
| `src/rng.ts` | `Rng`: sfc32 generator seeded through splitmix32; `fork()` gives independent streams, so adding a source does not shift the random numbers of another. |
| `src/idm.ts` | Intelligent Driver Model: `idmAcceleration`, `desiredGap`, parameter presets (Treiber et al. 2000, Kesting et al. 2007 car and truck, an urban preset), validation. |
| `src/equilibrium.ts` | Steady state of the IDM: equilibrium gap, speed and flow at a density, capacity, jam density, fundamental diagram points. |
| `src/stability.ts` | Linear stability: partial derivatives of the IDM, the long-wave string-stability criterion, the growth rate of every Fourier mode on a finite ring, and the unstable density ranges. |
| `src/mobil.ts` | MOBIL safety and incentive criteria (symmetric rules). |
| `src/network.ts` | `Link` (length, lanes, end: `wrap`, `exit` or `connect`; line or arc geometry), `Lane` (sorted vehicles, start and end for lanes that open or close, which neighbours may be entered), connections with turning weights, `poseAt` for drawing. |
| `src/vehicle.ts` | `Vehicle` state (link, lane, position, speed, acceleration, driver and lane-change parameters, its own random stream for route choice) and trip records. |
| `src/simulation.ts` | `Simulation`: owns links, sources, controllers and detectors and advances them with `step()`. Also `Source` (Poisson arrivals, entry queue). |
| `src/signals.ts` | `FixedTimeController`, `ActuatedController` (presence detection, minimum green, passage time, maximum green), `webster()` cycle and splits. |
| `src/detectors.ts` | `LoopDetector`: counts, flow, time-mean and harmonic-mean speed at a cross-section. |
| `src/saturation.ts` | `measureSaturationFlow()`: releases a standing queue at a stop line and times it. |
| `src/scenarios/*.ts` | Ready-made networks: `ringRoad`, `onRampMerge`, `signalGrid`, and the vehicle mixes `uniformMix` and `carTruckMix`. |
| `demo/` | Browser page: `views.ts` builds a scenario from the panel settings, `plan.ts` draws the plan view, `charts.ts` draws the live charts, `app.ts` wires the controls, `ramp.ts` holds the colour ramp, `results.ts` inlines the result charts, `bench.ts` is the browser benchmark. |
| `experiments/` | One file per experiment, each exporting `run(ctx)` that returns markdown, JSON data and chart files; `run-all.ts` runs them and rewrites `docs/RESULTS.md`; `browser-bench.ts` drives `demo/bench.html` in headless Chrome; `lib/` holds the SVG chart writer, a PNG encoder and ring probes. |
| `tests/` | `node:test` files (`*.test.ts`, run by `npm test`) for the models, determinism, the server and the examples; `tests/browser/demo-ui.ts` (`npm run test:browser`) drives the demo's controls in headless Chrome. |
| `scripts/release.ts` | `npm run release`: from a clean git tree, builds the npm package and a zip of the demo, with LICENSE, THIRD_PARTY_NOTICES.md, SHA256SUMS.txt and BUILD.txt. |
| `server/serve.ts` | Static file server for the demo, bound to 127.0.0.1, ports 47370-47379, GET and HEAD only, whitelisted mounts and extensions. |

## One time step

`Simulation.step()` advances every vehicle by `dt` (0.25 s by default) in a fixed order:

1. **Signals.** Every controller updates its state for the current time.
2. **Sources.** Arrivals up to now join the entry queue of their source; the vehicle at the head
   of the queue enters the lane with the most room when the gap allows it to follow the vehicle
   ahead at that vehicle's speed (see `docs/DECISIONS.md`, entry rule).
3. **Accelerations.** Each vehicle's IDM acceleration is computed from its leader in the same
   lane. The leader can be on the next link (the vehicle has already chosen its next link with its
   own random stream), a standing "virtual vehicle" at the end of a closing lane, or a stop line
   showing red, or amber when the driver can still stop at 3 m/s² or less.
4. **Lane changes.** On links with more than one lane, vehicles are visited lane by lane; a
   vehicle changes when MOBIL's safety and incentive criteria hold and its last change is at
   least the cooldown ago. A change is applied at once and the accelerations of the vehicles
   concerned are recomputed, so two vehicles cannot claim the same gap in one step.
5. **Integration.** Ballistic update: `x += v dt + a dt²/2`, `v += a dt`, with a vehicle that
   would reverse stopped at the point where its speed reaches zero.
6. **Transfers.** Vehicles past the end of a link wrap around (ring), leave the network (exit,
   with a trip record), or move to the next link; detectors record crossings.

Every random draw comes from a seeded stream (`Simulation.rng` and its forks, one per source and
one per vehicle), and the order of every loop is fixed. Two runs with the same seed and options
produce the same `stateHash()` after every step; `tests/determinism.test.ts` checks this.

## Data flow in the demo

```mermaid
flowchart LR
  panel["parameter panel<br/>(URL query)"] --> views["views.ts buildView()"]
  views --> simulation["Simulation"]
  raf["requestAnimationFrame"] --> step["steps for this frame<br/>(speed x real time)"]
  step --> simulation
  simulation --> plan["plan.ts: ticks on the road"]
  simulation --> charts["charts.ts: time-space, flow-density,<br/>signal timing, cumulative counts"]
  simulation --> table["Table 1: measurements"]
```

Parameter changes that keep the network (driver and lane-change parameters, demands) are applied
to the running simulation; changes to the network (scenario, length, lanes, grid size, seed)
rebuild it. The page state lives in the URL query, so every view can be linked and reproduced.

## Data flow in the experiments

`npm run experiments` runs `experiments/run-all.ts`, which imports each experiment, runs it,
writes `experiments/results/<id>.json` and its charts, and replaces the matching
`<!-- BEGIN GENERATED id -->` block of `docs/RESULTS.md`. Text outside those blocks is written by
hand. `--quick` writes to `.scratch/results-quick/` and leaves `docs/RESULTS.md` alone.

## Boundaries

- The library has no runtime dependencies and touches no DOM, file system or network.
- The demo runs entirely in the page; it sends nothing anywhere.
- The server binds 127.0.0.1 only, answers GET and HEAD only, serves three mounts with fixed
  extension lists, rejects encoded separators, dot segments and drive letters, and checks that
  the resolved real path stays inside its mount. `tests/server.test.ts` tries 20 traversal
  spellings against it.
