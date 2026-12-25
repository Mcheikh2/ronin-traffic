# Contributing to Ronin Traffic

Thank you for considering a contribution. This project is small on purpose: a library you can
read in an afternoon, and results you can regenerate with one command. Contributions that keep it
that way are the most welcome.

## Before you start

- For a bug, open an issue with the bug template: what you ran, the seed, what you expected and
  what happened. A seed and a parameter set that reproduce it are worth more than a description.
- For a new model, scenario or controller, open an issue first to agree on scope and on how it
  will be checked (against theory, a paper, or a measured property).

## Set up

```sh
git clone <your fork>
cd ronin-traffic
npm ci                 # Node.js 24 or newer
npm test               # unit, determinism, server and example tests
npm run typecheck
npm run test:browser   # the demo's controls in headless Chrome (needs Google Chrome)
```

## What a change needs

1. **Tests.** Library changes need a unit test. Changes to the step loop or the random number
   streams must keep `tests/determinism.test.ts` passing (same seed, same states).
2. **No new runtime dependencies.** The library must stay dependency-free and DOM-free.
3. **Erasable TypeScript only.** Node runs the sources directly: no enums, no parameter
   properties, no namespaces; import other files with their `.ts` extension.
4. **Results stay honest.** If a change alters simulation output, run `npm run experiments`
   and commit the regenerated `docs/RESULTS.md` blocks and `experiments/results/` files together
   with the change, and update the hand-written readings in RESULTS.md if they no longer hold.
   Never edit a number inside a generated block by hand.
5. **Decisions recorded.** A modelling choice that the papers do not dictate goes into
   `docs/DECISIONS.md` with its reason and its cost.
6. **Demo look.** The demo follows an engineering-report style: white page, black rules, Fira
   Sans and Fira Mono, one red hue for speed. Keep new views in that style, and run
   `npm run test:browser` after changing the page.

## Pull requests

- Keep a pull request to one change, and describe how you checked it.
- Fill in the pull request template.
- The CI workflow in `.github/workflows/ci.yml` runs type checks, tests, the build and a quick
  experiment run. It has not yet been run on a hosted service; if it fails for reasons outside
  your change, say so in the pull request.

## Releases

Release artifacts are built with `npm run release` in a clean checkout after `npm ci`. The
script refuses to run with uncommitted changes and writes the npm package, a zip of the demo,
LICENSE, THIRD_PARTY_NOTICES.md, SHA256SUMS.txt and BUILD.txt (commit, dates, commands) into
`release/`, or into the folder given with `-- --out <folder>`.

## Code of conduct

Everyone taking part is expected to follow the [Code of Conduct](CODE_OF_CONDUCT.md).

## Licence

By contributing you agree that your contribution is licensed under the Apache License 2.0, the
licence of this project.
