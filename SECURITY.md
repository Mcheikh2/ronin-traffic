# Security policy

## What is exposed

- **The library** (`src/`) performs no input/output: no files, no network, no DOM. It can be made
  to use a lot of memory or time by asking for very large networks; callers who pass untrusted
  sizes should bound them.
- **The demo server** (`server/serve.ts`, `npm run demo`) is meant for local viewing only. It
  binds to 127.0.0.1 and refuses other addresses by construction; it accepts ports 47370-47379
  only; it answers `GET` and `HEAD` only and checks the `Host` header; it serves three directories
  (`demo/`, `dist/`, `experiments/results/`) with fixed lists of file extensions, rejects encoded
  separators, dot segments, drive letters and control characters, and checks that the resolved
  real path stays inside the directory it was served from. Responses carry a strict Content
  Security Policy. `tests/server.test.ts` exercises these rules, including 20 path-traversal
  spellings. Do not put it behind a public address.
- **The demo page** runs entirely in the browser and sends nothing anywhere. Parameters come from
  the URL query and are clamped to their documented ranges.

## Supported versions

Only the latest release receives fixes.

## Reporting a vulnerability

Please do not open a public issue with exploit details. Open an issue titled "Security contact
request" without details, and a maintainer will arrange a private channel. Include the version or
commit, the steps to reproduce, and what an attacker could achieve. We aim to acknowledge reports
within a week; this is a small volunteer project, so fixes are best-effort.
