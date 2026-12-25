# Ronin Traffic (E02): status

Updated 2026-12-25. Version 0.1.0. Status: usable (see `ronin.project.json` for the full record).

## Done and exercised

- **Library** (`src/`, no runtime dependencies): IDM, MOBIL, equilibrium and linear stability,
  network and simulation engine (ballistic update, seeded random streams, state hash), ring road,
  on-ramp merge, one-way signal grid with fixed-time, Webster-timed and actuated control,
  saturation-flow measurement, loop detectors.
- **Tests:** `npm test`, 70 passed, 0 failed (`tests/last-run.txt`): models, determinism in five
  scenarios, server boundaries, examples.
- **Browser check:** `npm run test:browser`, 21 checks passed in headless Chrome 159
  (`tests/last-browser-run.txt`): every button, key, slider type, menu and scenario tab of the demo.
  It found one bug, fixed: "Restore published parameters" left the panel and the address showing
  the old values.
- **Experiments:** `npm run experiments` regenerated `docs/RESULTS.md` and `experiments/results/`
  from commit 26ab442 in 96.5 s; the browser benchmark (`npm run bench:browser`) ran on the same
  commit. `npm run experiments:quick` (the CI smoke run) passed.
- **Demo:** `npm run demo` on 127.0.0.1:47370; ring road, on-ramp merge and signal grid, and the
  measured-results page. Screenshots 01-07 in `docs/screenshots/`, no console errors.
- **Fresh clone** (Windows 11): `npm ci`, `npm run typecheck`, `npm test` (70 passed),
  `npm run build`, `npm run demo` served every page, script, chart and font.
- **Release:** `npm run release -- --out ../../builds/ronin-traffic` from a checkout with no
  uncommitted changes. The npm package was installed into an empty folder and gave the same
  results and state hashes as the source; the demo zip was extracted and served with
  `node server/serve.ts`.
- **Open-source package:** README, LICENSE (Apache-2.0), CONTRIBUTING, CODE_OF_CONDUCT,
  SECURITY, CHANGELOG, ROADMAP, ARCHITECTURE, THIRD_PARTY_NOTICES, issue and pull request
  templates, CI workflow, `docs/EXPLANATION.md`, `docs/DECISIONS.md`, `docs/RESULTS.md`, examples.

## Compared with the papers

- Jam outflow 1683-1691 veh/h against 1689 in Treiber et al. (2000): matches.
- MOBIL lane-change peak for politeness 1: 627 against about 600 per km and hour in Kesting et al.
  (2007): matches in shape and height; politeness 0 is 44 % higher (closed ring, not open road).
- Jam-front speed −13.0 to −13.8 km/h against about −15 km/h: does not match; cause not found.

## Not verified

- Linux, macOS, browsers other than Chrome, high-DPI screens.
- The CI workflow: written, never run.

## Next steps

See `ROADMAP.md`: the jam-speed gap, an open-road lane-change comparison, spillback-aware
actuated control, signal offsets, a Web Worker for the demo.
