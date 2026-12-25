# Ronin Traffic (E02): status

Updated 2026-12-25.

## State

- Research done: `../../research/ronin-traffic.md` (8 searches/fetches; both papers read in full).
- Library written (`src/`): seeded RNG, IDM, equilibrium and linear stability, MOBIL, network, simulation
  engine (ballistic update), ring road, on-ramp merge, one-way signal grid with fixed-time, Webster-timed
  and actuated control, saturation-flow measurement.
- Tests: 60 pass (`npm test`), including a determinism test for every scenario and a check that the
  simulated growth of a tiny perturbation matches the analytic finite-ring growth rate within 5 %.
- Not yet: experiments and docs/RESULTS.md, browser demo, screenshots, open-source package, release.

## Next steps

1. Experiment scripts (`experiments/`): fundamental diagram + stability diagram, growth rates, jam
   speed/outflow, MOBIL lane-change rate, signals (fixed / Webster / actuated), performance.
2. Browser demo on 127.0.0.1:47370 (`server/serve.ts` is written, untested so far).
3. Screenshots, docs, fresh-clone check, builds/ronin-traffic/.
