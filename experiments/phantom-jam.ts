/**
 * Phantom jam: on a ring in the unstable density range, one vehicle starts 0.1 m/s too slow. No
 * bottleneck, no incident; the jam grows out of the car-following dynamics alone. Output: a
 * time-space diagram (speed field plus sampled trajectories) at 35 veh/km, and a sweep over
 * density of how fast the disturbance grows and whether vehicles come to a stop.
 */
import { IDM_TREIBER_2000 as P, ringGrowthRate, ringRoad, type Vehicle } from "../src/index.ts";
import { rampRgb, rampTable } from "../demo/ramp.ts";
import { type Context, type Outcome, fmt, table } from "./lib/common.ts";
import { encodePng } from "./lib/png.ts";
import { patternVelocity, sampleRing, speedProfile } from "./lib/ringprobe.ts";
import { renderFigure, type Series } from "./lib/svg.ts";

const LENGTH = 2000;
const DENSITY = 35;
const DROP = 0.1;
const BIN = 10;
const EVERY = 5;
const TOP_SPEED = 120 / 3.6;

interface SweepRow {
  readonly length: number;
  readonly density: number;
  readonly vehicles: number;
  readonly linearRate: number;
  /** Time the first vehicle fell below 1 m/s (s), NaN if none did. */
  readonly firstStop: number;
  /** Slowest vehicle over the last 10 min (km/h). */
  readonly slowestKmh: number;
  readonly finalJams: number;
}

/** One ring run for the density sweep: no field, only the timing figures. */
function sweepCase(length: number, density: number, minutes: number): SweepRow {
  const r = ringRoad({ length, densityPerKm: density, seed: 1, speedDrop: DROP, perturbedVehicle: 0, recordTrips: false });
  const n = r.vehicleCount;
  let firstStop = NaN;
  let slowest = Infinity;
  let jams = 0;
  for (let t = EVERY; t <= minutes * 60; t += EVERY) {
    r.sim.run(EVERY);
    const s = sampleRing(r.link);
    if (Number.isNaN(firstStop) && s.stopped > 0) firstStop = t;
    if (t > (minutes - 10) * 60) slowest = Math.min(slowest, s.minV);
    jams = s.jams;
  }
  return { length, density, vehicles: n, linearRate: ringGrowthRate(P, n / length, n).rate, firstStop, slowestKmh: slowest * 3.6, finalJams: jams };
}

export async function run(ctx: Context): Promise<Outcome> {
  const minutes = ctx.quick ? 20 : 40;
  const r = ringRoad({ length: LENGTH, densityPerKm: DENSITY, seed: 1, speedDrop: DROP, perturbedVehicle: 0, recordTrips: false });
  const n = r.vehicleCount;
  const lane = r.link.lanes[0];
  if (!lane) throw new Error("no lane");
  const vehicles = [...lane.vehicles];
  const eqSpeed = (vehicles[1] as Vehicle).v;
  const tracked = vehicles.filter((_, i) => i % 10 === 0);
  const bins = LENGTH / BIN;
  const steps = (minutes * 60) / EVERY;
  const field: Float64Array[] = [];
  const tracks: Array<Array<[number, number]>> = tracked.map(() => []);
  let firstStop = NaN;
  const jamsOverTime: Array<[number, number]> = [];
  for (let k = 0; k <= steps; k++) {
    const t = k * EVERY;
    field.push(speedProfile(r.link, bins));
    tracked.forEach((veh: Vehicle, i) => (tracks[i] as Array<[number, number]>).push([t / 60, veh.x / 1000]));
    const s = sampleRing(r.link);
    if (Number.isNaN(firstStop) && s.stopped > 0) firstStop = t;
    jamsOverTime.push([t / 60, s.jams]);
    if (k < steps) r.sim.run(EVERY);
  }
  const last = field.slice(-120); // last 10 min
  const speedKmh = patternVelocity(last, BIN, EVERY, 12, 80) * 3.6;
  const finalJams = (jamsOverTime[jamsOverTime.length - 1] as [number, number])[1];
  const linear = ringGrowthRate(P, n / LENGTH, n);

  // Raster: time to the right, position upwards.
  const w = field.length;
  const h = bins;
  const px = new Uint8Array(w * h * 3);
  for (let x = 0; x < w; x++) {
    const col = field[x] as Float64Array;
    for (let b = 0; b < h; b++) {
      const [R, G, B] = rampRgb((col[b] as number) / TOP_SPEED, "field");
      const o = ((h - 1 - b) * w + x) * 3;
      px[o] = R;
      px[o + 1] = G;
      px[o + 2] = B;
    }
  }
  const png = encodePng(w, h, px);

  // Density sweep: how fast the same disturbance grows, and whether anyone stops.
  const sweepMinutes = ctx.quick ? 20 : 60;
  const cases: Array<[number, number]> = ctx.quick
    ? [
        [2000, 30],
        [2000, 35],
      ]
    : [
        [2000, 20],
        [2000, 25],
        [2000, 30],
        [2000, 35],
        [2000, 40],
        [2000, 50],
        [2000, 60],
        [4000, 30],
      ];
  const sweep = cases.map(([length, density]) => {
    const row = sweepCase(length, density, sweepMinutes);
    ctx.log(
      `  ${length} m ring at ${density} veh/km: first stop ${Number.isNaN(row.firstStop) ? "none" : fmt(row.firstStop / 60, 1) + " min"}, slowest in last 10 min ${fmt(row.slowestKmh, 1)} km/h, jams ${row.finalJams}`,
    );
    return row;
  });

  const stopText = Number.isNaN(firstStop) ? `No vehicle fell below 1 m/s within ${minutes} min.` : `First vehicle below 1 m/s at t = ${fmt(firstStop / 60, 1)} min.`;
  const trajectories: Series[] = tracks.map((tr) => ({ data: tr, line: { color: "#111", width: 0.6 }, marker: "none" as const, breakAbove: 1 }));
  const svg = renderFigure({
    id: "phantom",
    width: 1000,
    height: 500,
    title: "A phantom jam: stop-and-go waves grow from a 0.1 m/s disturbance on a ring road",
    subtitle: `IDM, Treiber et al. 2000 parameters; ${LENGTH / 1000} km single-lane ring, ${n} vehicles (${DENSITY} veh/km), dt 0.25 s, seed 1. Shade: speed; lines: every tenth vehicle.`,
    panels: [
      {
        x: { label: "Time (min)", min: 0, max: minutes },
        y: { label: "Position on the ring (km)", min: 0, max: LENGTH / 1000 },
        image: `data:image/png;base64,${png.toString("base64")}`,
        series: trajectories,
        legend: "none",
      },
    ],
    colorBar: { label: "speed (km/h)", min: 0, max: 120, colors: rampTable(24, "field"), ticks: [0, 30, 60, 90, 120] },
    footnote: [
      `${stopText} Linear growth rate of the least stable mode ${linear.rate.toExponential(2)} 1/s (e-folding ${fmt(1 / linear.rate / 60, 1)} min). Waves travel upstream at ${fmt(speedKmh, 1)} km/h (last 10 min).`,
    ],
  });
  const minutesText = (s: number): string => (Number.isNaN(s) ? `none within ${sweepMinutes} min` : `${fmt(s / 60, 1)} min`);
  const markdown = [
    `Configuration: ${LENGTH} m single-lane ring, ${n} vehicles (${DENSITY} veh/km), IDM with Treiber et al. (2000) Table I, dt 0.25 s, seed 1; vehicle 0 starts ${DROP} m/s below the equilibrium speed of ${fmt(eqSpeed * 3.6, 1)} km/h at t = 0. Speed field: linear interpolation between neighbouring vehicles on 10 m cells every 5 s.`,
    "",
    table(
      ["Measure", "Value", "Method"],
      [
        ["Linear growth rate, least stable mode", `${linear.rate.toExponential(3)} 1/s (e-folding ${fmt(1 / linear.rate / 60, 1)} min)`, "src/stability.ts, ringGrowthRate"],
        ["First vehicle below 1 m/s", Number.isNaN(firstStop) ? `none within ${minutes} min` : `${fmt(firstStop / 60, 2)} min`, "samples every 5 s"],
        [`Jams at t = ${minutes} min`, String(finalJams), "groups of vehicles below 1 m/s"],
        ["Upstream speed of the waves", `${fmt(speedKmh, 1)} km/h`, "cross-correlation of speed profiles 60 s apart, last 10 min"],
      ],
      ["l", "l", "l"],
    ),
    "",
    `**The same disturbance at other densities** (${DROP} m/s on one vehicle, seed 1, ${sweepMinutes} min, samples every 5 s; "slowest" is the slowest vehicle over the last 10 min)`,
    "",
    table(
      ["Ring (m)", "ρ (veh/km)", "N", "Linear growth rate (1/s)", "e-folding time (min)", "First vehicle below 1 m/s", "Slowest, last 10 min (km/h)", `Jams at ${sweepMinutes} min`],
      sweep.map((s) => [
        String(s.length),
        String(s.density),
        String(s.vehicles),
        s.linearRate.toExponential(2),
        s.linearRate > 0 ? fmt(1 / s.linearRate / 60, 1) : "decays",
        minutesText(s.firstStop),
        fmt(s.slowestKmh, 1),
        String(s.finalJams),
      ]),
    ),
    "",
    "![Phantom jam time-space diagram](../experiments/results/phantom-jam.svg)",
  ].join("\n");
  return {
    id: "phantom",
    markdown,
    data: {
      length: LENGTH,
      density: DENSITY,
      vehicles: n,
      minutes,
      firstStopSeconds: firstStop,
      finalJams,
      waveSpeedKmh: speedKmh,
      linearRate: linear.rate,
      jamsOverTime,
      sweepMinutes,
      sweep,
    },
    files: { "phantom-jam.svg": svg },
  };
}
