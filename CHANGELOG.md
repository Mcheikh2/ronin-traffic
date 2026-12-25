# Changelog

All notable changes are listed here. The format follows Keep a Changelog; versions follow
semantic versioning.

## [0.1.1] - 2026-12-25

Fixes from the independent review (see [VERIFICATION.md](VERIFICATION.md)). No published result
changed: the full experiment run gives byte-identical result files apart from timings.

### Fixed

- Demo: an address with a fractional whole-number field (`?scenario=ring&lanes=1.5`,
  `?scenario=grid&size=2.5`) left a blank page with an uncaught TypeError; such values are now
  rounded, as the sliders offer them.
- Demo: an in-range address whose ring cannot be built (`?scenario=ring&mix=mixed&length=300&density=140&seed=748`,
  where the random truck share leaves no room between vehicles) also left a blank page; the page
  now opens the scenario's default settings and says why in the caption.
- Library: on a ring, a detector crossing in the step that wraps past the end of the road was
  timed about one lap early. It affected `LoopDetector.lastCrossing` and custom lane observers on
  rings only; no scenario, experiment or demo view puts a detector on a ring.

### Changed

- RESULTS.md, README and ROADMAP: the jam-speed gap is explained with the paper's own formula and
  numbers (−14.1 km/h; −13.8 km/h with this model's jam density). The earlier text said the paper
  did not describe its measurement, which was wrong.
- RESULTS.md, section 5: the reading of the isolated intersection against Webster's formula now
  states the gaps at medium demand (Webster-timed plans 15 and 20 s above the formula).
- DECISIONS.md and EXPLANATION.md: the reason for `max(0, ·)` in the IDM's desired gap is stated
  correctly.

### Tests

- 71 unit, determinism, server and example tests (one new: ring crossing times in the step that
  wraps); 23 browser checks (two new: a fractional lane count, a ring that cannot be built).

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
