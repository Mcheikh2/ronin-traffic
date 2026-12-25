# Roadmap

Plans, not promises. Each item says how it would be checked, because an unmeasured feature does
not belong in this project.

## Next

- **Confirm the jam-speed explanation.** The jam front moves at −13.0 to −13.8 km/h here against
  "about −15 km/h" in Treiber et al. (2000). The paper's own formula and numbers give −14.1 km/h,
  and −13.8 km/h with this model's jam density (RESULTS.md, section 2), but that is arithmetic.
  Measure the jam fronts directly, vehicle by vehicle, instead of with the pattern estimator, whose
  steps are 0.6 km/h.
- **Open-road lane-change comparison.** Repeat Kesting et al. (2007), Fig. 3, on their 10 km open
  road with an on-ramp instead of a closed ring, to compare peak heights, not only shapes.
- **Spillback-aware actuation.** Stop extending a green whose downstream link is full, and measure
  whether actuated control still locks up under oversaturation (RESULTS.md, section 5).
- **Signal coordination.** Offsets for green waves on the grid, compared with the zero-offset
  plans used now.

## Later

- Other car-following models behind the same interface (Gipps, the adaptive cruise control model
  of Kesting and Treiber), with the same linear-stability check.
- The asymmetric ("keep right") MOBIL rules.
- Max-pressure signal control as a third family next to fixed-time and actuated.
- Off-ramps and origin-destination routes on the grid.
- A Web Worker for the simulation in the demo, so drawing and stepping share no thread.

## Not planned

- Replacing SUMO or commercial tools for real network studies; use them for calibrated models of
  real cities.
- 3D rendering.
