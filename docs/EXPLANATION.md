# How Ronin Traffic works

This page describes the models, the numerical scheme and the measurement methods behind the
numbers in [RESULTS.md](RESULTS.md). Choices that depart from the papers, or that the papers leave
open, are listed with their reasons in [DECISIONS.md](DECISIONS.md).

## 1. What is simulated

Ronin Traffic is a microscopic simulation: every vehicle is an object with a position along a
lane, a speed and a driver. Space is continuous and time advances in fixed steps of `dt`
(0.25 s unless stated). Roads are links with one or more lanes; a link ends by wrapping onto
itself (a ring road), by leaving the network, or by connecting to other links at a junction.

Units inside the library are SI: metres, seconds, m/s, m/s². Densities are vehicles per metre per
lane inside the code and vehicles per kilometre per lane in the text; flows are vehicles per hour.

## 2. Car following: the Intelligent Driver Model

Treiber, Hennecke and Helbing (2000) define the acceleration of a vehicle with speed `v`, gap `s`
to the rear of its leader and approaching rate `Δv = v − v_leader` as

```
dv/dt = a [ 1 − (v / v0)^δ − (s*(v, Δv) / s)² ]

s*(v, Δv) = s0 + max(0, v T + v Δv / (2 √(a b)))
```

| Symbol | Meaning | Treiber 2000, Table I | Kesting 2007 car / truck | Urban preset (this project) |
| :--- | :--- | ---: | ---: | ---: |
| v0 | desired speed | 120 km/h | 120 / 80 km/h | 50 km/h |
| T | safe time headway | 1.6 s | 1.2 s | 1.2 s |
| a | maximum acceleration | 0.73 m/s² | 1.5 m/s² | 1.2 m/s² |
| b | comfortable deceleration | 1.67 m/s² | 2.0 m/s² | 2.0 m/s² |
| δ | acceleration exponent | 4 | 4 | 4 |
| s0 | jam distance | 2 m | 2 m | 2 m |
| l | vehicle length | 5 m | 4 / 12 m | 5 m |

The free-road term `1 − (v/v0)^δ` makes a vehicle accelerate towards `v0`; the interaction term
`(s*/s)²` makes it brake when the gap is smaller than the desired gap `s*`, which grows with speed
(`v T`) and with the rate of approach (the `v Δv / (2√(ab))` term, which keeps braking near `b` in
normal situations). Two small changes to the formula as printed in the paper are described in
DECISIONS.md: the `max(0, ·)` on the dynamic part of `s*` (a common safeguard: without it a
leader pulling away fast makes `s*` smaller than `s0`, and a much faster one makes it negative, so
that its square brakes the follower although the gap is opening), and a floor of −9 m/s² on the
acceleration, a physical braking limit.

## 3. Numerical update

The state is advanced with the ballistic scheme recommended by Treiber and Kanagaraj (2015):

```
x(t + dt) = x(t) + v(t) dt + a(t) dt² / 2
v(t + dt) = v(t) + a(t) dt
```

with the acceleration held constant over the step. If the speed would become negative within the
step, the vehicle stops where its speed reaches zero instead (`dx = −v²/(2a)`) and stays at rest.
All accelerations of a step are computed from the state at the start of the step before any
vehicle moves, so the order of vehicles does not matter for car following.

With `dt` = 0.25 s the measured perturbation growth rates differ from linear theory by up to
18 % at high density; with `dt` = 0.1 s they agree within 3.3 % at every tested density
(RESULTS.md, section 1). Saturation flow, time lost per stop, jam outflow and jam speed change by
less than 1 % between the two steps (RESULTS.md, sections 2 and 5).

## 4. Steady state and the fundamental diagram

In homogeneous traffic every vehicle drives at the same speed `v` with the same gap, so
`dv/dt = 0` and `Δv = 0`. Solving the IDM for the gap gives the equilibrium gap

```
se(v) = (s0 + v T) / √(1 − (v / v0)^δ)
```

The density is `ρ = 1 / (se + l)` and the equilibrium flow `Qe(ρ) = ρ ve(ρ)`; `src/equilibrium.ts`
inverts `se(v)` by bisection. The curve `Qe(ρ)` is the model's fundamental diagram. Its maximum is
the static capacity (1743 veh/h at 26.1 veh/km for Table I); at standstill the density is
`1/(s0 + l)`, 142.9 veh/km for Table I.

## 5. Linear stability

<a id="linear-stability"></a>

Write the IDM as `dv_n/dt = f(s_n, v_n, Δv_n)` for vehicle `n` following vehicle `n − 1`, and let
`fs`, `fv`, `fΔv` be its partial derivatives at the equilibrium `(se, ve, 0)`. For the IDM,

```
fs  =  2 a s*² / se³                                  (> 0)
fv  = −a [ δ (ve/v0)^δ / ve + 2 s* T / se² ]          (< 0)
fΔv = −(s* ve / se²) √(a / b)                         (< 0)
```

with `s* = s0 + ve T`. A small position perturbation `y_n` then obeys

```
d²y_n/dt² = fs (y_{n−1} − y_n) + fv dy_n/dt + fΔv (dy_n/dt − dy_{n−1}/dt)
```

Trying `y_n = z^n e^(λ t)` with `z = e^(iθ)` and writing `w = e^(−iθ)` gives the characteristic
equation

```
λ² − λ (fv + fΔv (1 − w)) + fs (1 − w) = 0
```

On a ring of `N` vehicles the admissible wave numbers are `θ = 2πk/N`, `k = 1 … N − 1`. The
largest real part of the roots over all `k` is the growth rate of the least stable mode; it is
positive when homogeneous traffic on that ring is unstable. `ringGrowthRate()` in
`src/stability.ts` computes it exactly.

For an infinitely long platoon the most dangerous modes are the long waves, `θ → 0`. Expanding
the roots to second order in `θ` gives the string-stability condition reviewed by Wilson and Ward
(2011):

```
fv² / 2 + fv fΔv − fs ≥ 0        (stable)
```

(their relative speed has the opposite sign, so their middle term carries a minus sign). For the
Table I parameters the condition fails between 20.42 and 142.86 veh/km: homogeneous traffic in
that range amplifies small perturbations. A finite ring is slightly more stable because its longest
wave has finite length; on a 4 km ring the unstable range among the tested densities starts at
22.5 veh/km.

How the check is made (RESULTS.md, section 1): one vehicle on a uniform ring starts `10⁻⁴` m/s
slower than the others; the standard deviation of all speeds is sampled every 5 s; the slope of
its logarithm over the interval where it grows exponentially (or decays, for stable densities) is
the measured rate, compared with `ringGrowthRate()`.

## 6. Lane changing: MOBIL

Kesting, Treiber and Helbing (2007) let a vehicle `c` change lanes when two criteria hold. With
`o` its old follower, `n` its new follower, and a tilde marking accelerations after the change,
all computed with the car-following model and each vehicle's own parameters:

```
safety     ã_n ≥ −b_safe
incentive  ã_c − a_c + p [ (ã_n − a_n) + (ã_o − a_o) ] > Δa_th
```

`p` is the politeness factor (0: selfish; 1: a follower's loss counts as much as one's own gain),
`Δa_th` a threshold against frivolous changes, `b_safe` the hardest braking a change may impose on
the new follower. The default here is `p` = 0.25, `Δa_th` = 0.1 m/s², `b_safe` = 4 m/s² (Table 1
of the paper; the paper varies `p` between 0 and 1). Only the symmetric rule is implemented, so
vehicles may pass on either side; the paper's asymmetric "keep right" variant is not.

Lane changes are instantaneous. A vehicle is considered once per step, and a change is applied
immediately, with the accelerations of the vehicles concerned recomputed, so that two vehicles
cannot take the same gap in one step. By default a vehicle waits at least 3 s between two changes
(0 s in the comparison with the paper, which has no such wait).

Merging from a lane that ends follows the paper's on-ramp model: the end of the lane acts as a
standing virtual vehicle, so the lane becomes less attractive as the vehicle approaches it, and
the merging vehicle uses `p` = 0.

## 7. Networks

**Ring road** (`ringRoad`). One link that wraps onto itself, one or more lanes, drawn as a
circle. Vehicles start evenly spaced at the equilibrium speed of the chosen density; one vehicle
can start slightly slower (`speedDrop`) to seed a perturbation, and `Simulation.brake()` can make a
vehicle brake hard for a while.

**On-ramp merge** (`onRampMerge`). A 4 km main road with two through lanes and an acceleration
lane from 2.6 to 2.9 km that closes at its end, fed by a 250 m ramp joining at 12°. Vehicles enter
the main road and the ramp from Poisson sources and leave at the end of the main road. Loop
detectors sit at 1 km, at 2.5 km (100 m before the merge) and at 3.9 km.

**Signal grid** (`signalGrid`). Streets in a rectangular grid, one-way with directions alternating
as in Manhattan, 200 m blocks. Each intersection has two approaches and two phases, so no movements
conflict. Intersections are points: a vehicle crosses the 12 m box in no time. At each
intersection a vehicle continues straight or turns onto the crossing street with probability
`turnShare`, drawn from its own random stream when it enters the link. Vehicles that cannot enter
the network wait in a queue at the entry (a "vertical" queue with no length), and their waiting
time counts as delay.

## 8. Signal control

All controllers use an amber of 3 s and an all-red of 2 s after each green, so a two-phase cycle
loses 10 s.

- **Fixed time.** A cycle of 60 s with two greens of 25 s, the same at every junction, all offsets
  zero (no coordination).
- **Webster.** Cycle `C0 = (1.5 L + 5) / (1 − Y)` (Webster 1958), with `L` = 10 s lost per cycle
  and `Y` the sum over the phases of demand divided by saturation flow; greens split in
  proportion to each phase's ratio; cycle limited to 30-120 s (120 s when `Y` ≥ 0.95, where the formula breaks down), greens at
  least 5 s. The saturation
  flow is measured in the model by releasing a standing queue (1585 veh/h for the urban preset).
  The same plan is applied at every junction with zero offsets.
- **Actuated** (presence mode, after the Signal Timing Manual, NCHRP Report 812). Each approach has
  one detector covering its last 30 m. A green lasts at least 5 s; after that it ends when the
  detector has been empty for the passage time of 2 s (gap-out) or when it reaches 40 s (max-out),
  provided the other approach has a vehicle waiting; with no conflicting call the green rests.

**Amber and red.** A driver who sees amber stops if that needs a deceleration of 3 m/s² or less,
and keeps that decision until the light changes; otherwise the driver continues. A red light is
treated as a standing vehicle at the stop line. Vehicles that cross on red are counted
(`stats.redLightViolations`); none did in the published grid runs.

**Webster's delay formula.** For a single approach with cycle `C`, green ratio `λ = g/C`, flow `q`
and degree of saturation `x = q / (λ s)`:

```
d = C (1 − λ)² / (2 (1 − λ x)) + x² / (2 q (1 − x)) − 0.65 (C / q²)^(1/3) x^(2 + 5λ)
```

RESULTS.md compares it with the simulated delay at an isolated intersection.

## 9. Measurement methods

| Quantity | Method | Where |
| :--- | :--- | :--- |
| Flow and density over a road section | Edie's generalised definitions: flow = total distance travelled in the section during the interval / (section length × interval); density = total time spent / (section length × interval) | demo, flow-density chart |
| Local density on a ring | `1 / (gap + length)` of each vehicle | ring experiment |
| Ring flow | density × mean speed over all vehicles | ring experiment |
| Flow and speed at a point | loop detector: crossings per hour; harmonic mean of crossing speeds (estimates the space-mean speed) | on-ramp experiment |
| Jam propagation velocity | the shift that best correlates speed profiles (10 m bins) 60 s apart; and the slope of the line through jammed rings in the flow-density plane | ring and phantom-jam experiments |
| Trip delay | exit time − arrival time at the network edge − free-flow time of the route | signal experiments |
| Stops | number of times a vehicle's speed falls below 0.5 m/s after being faster | signal experiments |
| Lane-change rate | lane changes counted on the whole ring / (ring length × duration) | lane-change experiment |
| Cost per step | median wall time of batches of at least about 120 ms of steps | performance |

## 10. Determinism

Every random number comes from `Rng` (sfc32 seeded through splitmix32). The simulation forks one
stream for its own use and one for the sources; each source forks its own; each vehicle receives a
seed for its route choices when it is generated. Adding a source or a vehicle therefore does not
change the random numbers of the others. Loops run in a fixed order, and no time-of-day,
`Math.random` or iteration over unordered collections enters the state.

`Simulation.stateHash()` is an FNV-1a hash of the time and every vehicle's id, lane, position and
speed (bit patterns of the floating-point values) and every signal state. `tests/determinism.test.ts`
runs five scenarios (single-lane ring, three-lane mixed ring, on-ramp, actuated grid, fixed-time
grid) twice with the same seed and compares the hashes after 1, 5 and 10 simulated minutes,
checks that another seed gives other states, and scans the library source for `Math.random` and
clock reads. The guarantee is for the same JavaScript engine version:
the IEEE-754 arithmetic is exact, but functions such as `Math.pow` and `Math.exp` are not required
to give identical last bits across engines.

## 11. How the demo draws

The plan view draws each vehicle as a short tick across its lane, so spacing along the road shows
density and shade shows speed. The shade comes from a single-hue ramp in OKLCH (hue 27°): dark is
slow or stopped, light is fast; trucks are drawn as thicker ticks. Lanes are drawn wider than to
scale so that the ticks stay visible. The time-space diagram interpolates speed between
neighbouring vehicles on a fixed grid and overlays the path of every tenth vehicle.
