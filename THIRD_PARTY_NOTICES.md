# Third-party notices

Ronin Traffic is licensed under the Apache License 2.0 (see `LICENSE`). It has **no runtime
dependencies**: the library in `dist/src` and the browser demo contain only this project's code,
plus the fonts listed below. Licences were read from each package's `package.json` (`license`
field) in `node_modules` on 2026-12-25, and from the font licence files shipped in the packages.

## Bundled with the demo

| Asset | Version | Licence | Copyright | Where | Source |
| :--- | :--- | :--- | :--- | :--- | :--- |
| Fira Sans (latin 400, 400 italic, 500, 600; greek 400, 500), WOFF2 | from `@fontsource/fira-sans` 6.0.0 | SIL Open Font License 1.1 (`OFL-1.1`) | Copyright (c) 2012-2015, The Mozilla Foundation and Telefonica S.A. | `demo/fonts/fira-sans-*.woff2`, licence text in `demo/fonts/OFL-FiraSans.txt` | https://github.com/fontsource/font-files |
| Fira Mono (latin 400, 500), WOFF2 | from `@fontsource/fira-mono` 6.0.0 | SIL Open Font License 1.1 (`OFL-1.1`) | Copyright (c) 2012-2013, The Mozilla Corporation and Telefonica S.A. | `demo/fonts/fira-mono-*.woff2`, licence text in `demo/fonts/OFL-FiraMono.txt` | https://github.com/fontsource/font-files |

The font files are unmodified copies of the files in those packages. The OFL allows bundling and
redistribution with software; the fonts may not be sold by themselves.

## Development dependencies (not shipped in the library or the demo)

| Package | Version | Licence (package.json) | Used for |
| :--- | :--- | :--- | :--- |
| `typescript` | 7.1.2 | Apache-2.0 | type checking and the browser build |
| `@typescript/typescript-win32-x64` (platform binary of `typescript`; other platforms install their own) | 7.1.2 | Apache-2.0 | as above |
| `@types/node` | 24.19.5 | MIT | Node.js type definitions |
| `undici-types` (dependency of `@types/node`) | 7.24.6 | MIT | type definitions |
| `@fontsource/fira-sans` | 6.0.0 | OFL-1.1 | source of the bundled Fira Sans files |
| `@fontsource/fira-mono` | 6.0.0 | OFL-1.1 | source of the bundled Fira Mono files |
| `playwright-core` | 1.66.1 | Apache-2.0 | driving Google Chrome in `npm run bench:browser` and `npm run test:browser`; downloads no browser |

`playwright-core` ships a `NOTICE` file; it is not redistributed by this project.

## Not included

- Google Chrome, used by the optional browser benchmark, is not included or downloaded; the
  benchmark uses the copy installed on the machine.
- No code was copied from the papers or from other simulators. The models are implemented from
  the equations published in the papers cited in `README.md`.
