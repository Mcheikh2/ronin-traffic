# Changelog

All notable changes are listed here. The format follows Keep a Changelog; versions follow
semantic versioning.

## [0.1.0] - 2026-12-25

First release.

### Added

- Library: Intelligent Driver Model (Treiber et al. 2000) with presets, MOBIL lane changes with
  symmetric rules (Kesting et al. 2007), ballistic update, seeded random streams, state hash.
- Analytic checks: equilibrium speed, flow and fundamental diagram; capacity and jam density;
  long-wave string stability and the exact growth rate of perturbations on a finite ring.
- Networks: ring road (any number of lanes), on-ramp merge with an acceleration lane, Manhattan
  grid of signalised intersections; Poisson sources with entry queues; loop detectors.
- Signal control: fixed-time plans, Webster cycle and splits, fully actuated control with presence
  detection (gap-out, max-out, rest in green); saturation-flow measurement.
- Experiments that regenerate `docs/RESULTS.md`: growth rates against linear theory, the stability
  diagram of Treiber et al. (2000), phantom-jam emergence, MOBIL lane-change rates, fixed-time
  against actuated control (isolated and 3 x 3 grid, with gridlock detection), on-ramp bottleneck,
  performance in Node.js and in headless Chrome.
- Browser demo on 127.0.0.1:47370: live plan view, time-space diagram, flow-density chart, signal
  timing, cumulative counts and a measurement table; parameters in the URL.
- Examples, tests (unit, determinism, server, examples), a browser check that drives the demo's
  controls in headless Chrome (`npm run test:browser`), documentation.
