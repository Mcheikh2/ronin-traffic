# Ronin Traffic (E02): status

Updated 2026-12-25. Version 0.1.1. Status: usable. Independent review (wave 2):
**verified-with-issues**, see `VERIFICATION.md`; the full record is in `ronin.project.json`.

## Done and exercised

- **Library** (`src/`, no runtime dependencies): IDM, MOBIL, equilibrium and linear stability,
  network and simulation engine (ballistic update, seeded random streams, state hash), ring road,
  on-ramp merge, one-way signal grid with fixed-time, Webster-timed and actuated control,
  saturation-flow measurement, loop detectors.
- **Tests:** `npm test`, 71 passed, 0 failed (`tests/last-run.txt`): models, determinism in five
  scenarios, server boundaries, examples, and (new in 0.1.1) ring detector times in the step that
  wraps.
- **Browser check:** `npm run test:browser`, 23 checks passed in headless Chrome 159
  (`tests/last-browser-run.txt`): every button, key, slider type, menu and scenario tab of the demo,
  plus two bad addresses (a fractional lane count; a ring that cannot be built).
- **Experiments:** `npm run experiments` regenerated `docs/RESULTS.md` and `experiments/results/`
  from commit 26ab442 in 96.5 s. The review's two full runs (108.6 s and 87.2 s) reproduced every
  result file byte for byte apart from timings. `npm run experiments:quick` (the CI smoke run)
  passed.
- **Demo:** `npm run demo` on 127.0.0.1:47370; ring road, on-ramp merge and signal grid, and the
  measured-results page. Screenshots 01-07 and the review's captures in `docs/screenshots/`, no
  console errors.
- **Fresh clone** (Windows 11, builder and review): `npm ci`, `npm run typecheck`, `npm test`,
  the three examples, `npm run build`, `npm run demo`.
- **Release 0.1.1:** `npm run release -- --out ../../builds/ronin-traffic` from commit e61c3b3 with
  no uncommitted changes. `sha256sum -c` passed. The npm package, installed into an empty folder,
  gave the same state hashes as the source. The demo zip's files match the commit, and served
  with `node server/serve.ts` its pages loaded with no console errors.
- **Open-source package:** README, LICENSE (Apache-2.0), CONTRIBUTING, CODE_OF_CONDUCT,
  SECURITY, CHANGELOG, ROADMAP, ARCHITECTURE, THIRD_PARTY_NOTICES, issue and pull request
  templates, CI workflow, `docs/EXPLANATION.md`, `docs/DECISIONS.md`, `docs/RESULTS.md`, examples.

## Compared with the papers

- Jam outflow 1683-1691 veh/h against 1689 in Treiber et al. (2000): matches.
- MOBIL lane-change peak for politeness 1: 627 against about 600 per km and hour in Kesting et al.
  (2007): matches in shape and height; politeness 0 is 44 % higher (closed ring, not open road).
- Jam-front speed −13.0 to −13.8 km/h against "about −15 km/h". The paper's own formula and
  numbers give −14.1 km/h, and −13.8 km/h with this model's jam density, so the gap is explained
  on paper. A direct measurement of the fronts is still to be done.

## Fixed in the review (0.1.1)

- Demo addresses with a fractional whole-number value, or an in-range ring that cannot be built,
  no longer leave a blank page.
- Ring detectors now time a crossing in the step that wraps correctly (it was one lap early).
- Wrong statements corrected: the jam-speed paragraph in RESULTS.md, the reason for `max(0, ·)` in
  the IDM's desired gap (DECISIONS.md, EXPLANATION.md), the Webster reading in section 5.

## Not verified

- Linux, macOS, browsers other than Chrome, high-DPI screens, keyboard-only use.
- The CI workflow: written, never run.

## Next steps

See `ROADMAP.md`: a direct measurement of the jam fronts, an open-road lane-change comparison,
spillback-aware actuated control, signal offsets, a Web Worker for the demo.
