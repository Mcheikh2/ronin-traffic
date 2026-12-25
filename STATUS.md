# Ronin Traffic (E02): status

Updated 2026-12-25.

## State

Started. Folder, git repository, manifest and this file exist. Nothing is built yet.

## Plan

1. Research (at most 8 searches/fetches): existing simulators (SUMO, traffic-simulation.de / MovSim,
   CityFlow, small JS projects), licences, maintenance, gaps. Read the IDM (Treiber, Hennecke, Helbing
   2000) and MOBIL (Kesting, Treiber, Helbing 2007) papers. Write research/ronin-traffic.md.
2. ARCHITECTURE.md: a DOM-free TypeScript library (`src/`), a browser demo (`demo/`), experiment
   scripts (`experiments/`), tests (`tests/`).
3. Library: seeded RNG, IDM, MOBIL, ballistic integration, links with lanes, ring road, on-ramp merge,
   one-way grid with signalised intersections, fixed-time and actuated signal controllers, Edie
   measurements, analytic equilibrium and linear string-stability of IDM.
4. Experiments with one command: fundamental diagram, phantom-jam emergence against the linear
   stability prediction, fixed-time against actuated throughput and delay, performance (vehicles per
   frame budget). Results in docs/RESULTS.md with method, seed, configuration and machine.
5. Browser demo on 127.0.0.1:47370 with live visualisation and parameter controls.
6. Tests: unit tests, determinism test, server boundary tests; save the run to tests/last-run.txt.
7. Screenshots, open-source package, fresh-clone check, release artifact in builds/ronin-traffic/.

## Next steps

Step 1 (research).
