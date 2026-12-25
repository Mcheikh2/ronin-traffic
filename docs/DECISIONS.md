# Decisions

Each entry gives the decision, the reason, and what it costs. Dates are when the decision was
made. Model choices that change numbers are also flagged in [RESULTS.md](RESULTS.md) where they
matter.

## Tooling

**TypeScript run directly by Node 24 (type stripping), compiled only for the browser.**
2026-12-25. Node 24 runs `.ts` files whose types can be erased, so tests, experiments and the
server need no build step. The library uses only erasable syntax (`erasableSyntaxOnly`: no enums,
no parameter properties) and `.ts` import specifiers, rewritten to `.js` by `tsc` for the browser
build. Cost: Node 24 or newer is required.

**No runtime dependencies.** 2026-12-25. The simulation needs only arithmetic. Development
dependencies are TypeScript, Node's type definitions, two font packages and `playwright-core`
for the optional browser benchmark and the browser check of the demo. Tests use `node:test`.

**Charts written as SVG by a small module (`experiments/lib/svg.ts`, under 400 lines), not a charting library.** 2026-12-25. The charts
follow one engineering-report style and are generated in Node without a browser; a dependency
would bring its own look and weight.

**Release zip written by the release script itself.** 2026-12-25. `scripts/release.ts` writes the
demo zip with Node's `zlib` (deflate, CRC-32) in about 50 lines, because the `tar` and `zip`
tools differ between Windows, macOS and Linux and a zip library would be a dependency for one
file. Entry times are the commit date, so two builds of one commit hold the same files. Cost: no
file permissions or directory entries in the zip; it was checked by extracting it with the
Windows `tar` tool only.

**Browser check outside `npm test`.** 2026-12-25. `tests/browser/demo-ui.ts` needs Google Chrome,
which `npm test` should not require, so it is a separate command (`npm run test:browser`) and
the CI workflow runs it on Linux only.

## Models

**IDM desired gap with `max(0, ·)`.** 2026-12-25. `s* = s0 + max(0, vT + vΔv/(2√(ab)))`. Without
the `max`, a leader pulling away fast makes `s*` smaller than `s0`, so the braking term becomes
weaker than the minimum gap `s0` alone would make it; a leader much faster still makes `s*`
negative, and its square in `(s*/s)²` then makes the follower brake although the leader is
moving away. The paper's formula has no `max`; the difference only appears when the leader is
more than `2T√(ab)` faster than the follower (3.5 m/s with Table I). (Corrected in the wave-2
review: this entry used to say the follower would accelerate harder than on a free road, which
the IDM cannot do, because its interaction term is never positive.)

**Deceleration floor of 9 m/s².** 2026-12-25. The IDM can ask for unbounded braking when a gap
closes suddenly (a lane change in front, a light turning red). Real brakes stop near 9 m/s², so
the acceleration is clamped there (`MAX_DECELERATION`). In the published runs the smallest gap
stays positive (no collisions); `tests/ring.test.ts`, `tests/onramp.test.ts`, `tests/mobil.test.ts` and `tests/signals.test.ts` check this.

**Ballistic update with `dt` = 0.25 s by default.** 2026-12-25. Treiber and Kanagaraj (2015)
recommend the ballistic scheme for the IDM; 0.25 s is the step of Kesting et al. (2007). The
linear-stability check shows its cost: growth rates up to 18 % above theory at high density, 3 %
at 0.1 s. The published experiments report both steps where it matters.

**MOBIL: symmetric rules only, politeness 0.25 by default, 3 s between two changes of one
vehicle.** 2026-12-25. The symmetric rule is the one the paper's Fig. 3 uses. `p` = 0.25 is a
middle value of the paper's range. Without a wait, a vehicle can change back and forth in
consecutive steps when two lanes are nearly equal; 3 s removes that without changing the
lane-change rate much (RESULTS.md, section 4, compares 0 s and 3 s). The comparison with the
paper uses 0 s, as the paper does.

**Lane changes applied one at a time within a step.** 2026-12-25. Simultaneous decisions would
let two vehicles move into the same gap. Sequential application costs a dependence on visiting
order (lane by lane, rear to front), which is fixed, so runs stay deterministic.

**On-ramp merge as in Kesting et al. (2007).** 2026-12-25. The end of the acceleration lane is a
standing virtual vehicle and merging vehicles use politeness 0, as the paper describes for its
on-ramp. Acceleration lane 300 m, the paper's merging length.

**Entry rule for sources.** 2026-12-25. A waiting vehicle enters only when the gap to the first
vehicle on the link lets it follow that vehicle at its speed (equilibrium speed for that gap not
below the leader's speed, capped by the entry speed, minus 0.5 m/s). An earlier rule inserted a
vehicle as soon as the gap exceeded `s0` + 2 m, at the equilibrium speed for that gap; under heavy
demand that made the entry discharge like a standing queue and cap the flow below the road's
capacity, so the on-ramp bottleneck was never reached. Vehicles that cannot enter wait in a queue
of unlimited length at the entry (a "vertical" queue), and their wait counts as delay.

**Point intersections.** 2026-12-25. Vehicles cross a junction in no time; the 12 m box only
sets the geometry. This matches the stop-line model of most IDM-based simulators, avoids conflict
handling inside the box, and is possible because each junction has two non-conflicting phases.
Cost: no left-turn conflicts, no blocking of the box, and slightly short travel times.

**Manhattan grid with two phases, routes drawn per link.** 2026-12-25. One-way streets with
alternating directions give two approaches per junction and no conflicting movements. At each
junction a vehicle turns with probability `turnShare` (0.2 in the experiments), drawn from its own
random stream, so route choices do not depend on other vehicles. Cost: no origin-destination
matrix; demand is a rate per entry.

**Uncoordinated signals (all offsets zero).** 2026-12-25. Coordination (green waves) would favour
fixed-time control on this grid and is a study of its own. Every controller starts its cycle at
t = 0; fixed and Webster plans are the same at every junction, actuated junctions run on their
own detectors.

**Amber: stop if it takes 3 m/s² or less, and keep the decision.** 2026-12-25. A fixed decision
avoids a driver who stopped turning back into one who goes as the deceleration needed changes.

**Webster timing with `L` = 10 s and the model's own saturation flow.** 2026-12-25. Lost time per
phase is taken as amber plus all-red (5 s), and the saturation flow is measured in the model
(1585 veh/h for the urban preset) rather than assumed. Start-up lost time (2.9 s measured) is not
added to `L`; Webster's cycles are therefore a little short for this driver.

**Actuated control in presence mode.** 2026-12-25. One 30 m detector per approach, minimum green
5 s, passage time 2 s, maximum green 40 s, rest in green. These are round values in the ranges the
Signal Timing Manual (NCHRP Report 812) discusses for presence detection at an urban intersection;
they were not tuned on the results.

**Urban driver preset.** 2026-12-25. Signals need a city driver: v0 50 km/h, T 1.2 s, a 1.2 m/s²,
b 2 m/s², s0 2 m, length 5 m. These are typical values, not taken from one paper.

## Experiments

**Every number generated by a script, text outside generated blocks written by hand.**
2026-12-25. `npm run experiments` rewrites the generated blocks of RESULTS.md, so a number in a
table cannot drift from the code that produced it.

**The ring is checked against linear theory before comparing with the papers.** 2026-12-25. If
the simulator did not reproduce the exact growth rate of small perturbations, agreement or
disagreement with the papers would mean little.

**Phantom-jam figure at 35 veh/km.** 2026-12-25. At 30 veh/km on a 2 km ring (60 vehicles) the
waves saturate at about 11 km/h and no vehicle stops within 60 min; at 35 veh/km vehicles come to
a stop after 18 min. The figure shows the second case, and a table reports both and more
densities. The demo's default density is 35 veh/km for the same reason.

**Gridlock reported, not prevented.** 2026-12-25. Under oversaturation some actuated runs on the
grid lock up (no vehicle leaves for the last 10 minutes). Nothing in the model prevents gridlock,
as nothing in a real grid does without "do not block" rules or metering; the experiment reports how
many runs locked up.

## Demo

**Engineering-report look.** 2026-12-25. White page, black rules, Fira Sans and Fira Mono, a
single-hue red ramp for speed. Vehicles are ticks across the lane rather than car icons: spacing
reads as density, shade as speed, and 10 000 ticks stay legible.

**Lanes wider than to scale.** 2026-12-25. At the scale of a 4 km road a lane is a fraction of a
pixel; the plan view uses a fixed lane width in pixels per window, and says so in the caption.

**State in the URL.** 2026-12-25. Every parameter, the seed, the playback speed and a fast-forward
time are query parameters, so a view can be linked, reproduced and captured.

## Review (wave 2)

Decisions taken by the independent reviewer on 2026-12-25; the full record is in
[VERIFICATION.md](../VERIFICATION.md).

**Whole-number fields are rounded, and a first build that fails falls back to the defaults.**
`?lanes=1.5`, `?size=2.5` and the in-range `?mix=mixed&length=300&density=140&seed=748` (whose
random truck share leaves no room on the ring) used to leave a blank page and an uncaught
TypeError. Rounding matches what the sliders offer; the fallback keeps the reason in the caption.
Cost: a fractional value in an address is silently changed, as out-of-range values already were.

**Crossing times on a ring: only the wrap case was fixed; the linear interpolation stays.** A
crossing in the step that wraps a ring was timed one lap early. The time is still interpolated
linearly within the step, which is exact only at constant speed; making it exact for accelerating
vehicles would move the measured saturation flow, and with it the Webster plans and section 5 of
RESULTS.md, so it was left for a separate, re-measured change.

**Version 0.1.1.** The fixes change the demo and the library, so the rebuilt artifacts differ from
the 0.1.0 files the builder hashed; they carry a new version instead of the same name.

**The jam-speed gap explained by arithmetic, not re-measured.** RESULTS.md section 2 now shows that
the paper's own formula and numbers give −14.1 km/h, and −13.8 km/h with this model's jam density.
No experiment output changed, so the generated blocks keep the builder's run (commit 26ab442); the
review's reruns gave byte-identical result files apart from timings.
