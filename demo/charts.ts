/**
 * Live charts beside the plan view, drawn on canvas in the same report style as the result
 * charts: time-space diagram, flow-density scatter over the equilibrium curve, signal timing
 * diagram and cumulative counts.
 */
import { rampRgb, rampTable } from "./ramp.ts";

const INK = "#111111";
const MUTED = "#5c5c5c";
const GRID = "#ebebeb";
const FONT = "'Fira Sans', 'Helvetica Neue', Arial, sans-serif";
const MONO = "'Fira Mono', Consolas, monospace";
const BUCKETS = 24;
const TICKS = rampTable(BUCKETS, "tick");
export const ACCENT_INK = TICKS[3] as string;
const FIELD = Array.from({ length: 48 }, (_, i) => rampRgb(i / 47, "field"));
const WHITE: readonly [number, number, number] = [255, 255, 255];

function bucket(v: number, scale: number): number {
  return Math.min(BUCKETS - 1, Math.max(0, Math.floor((v / scale) * BUCKETS)));
}

function niceStep(span: number, count: number): number {
  const raw = span / count;
  const p = Math.pow(10, Math.floor(Math.log10(raw)));
  for (const m of [1, 2, 2.5, 5, 10]) if (span / (m * p) <= count) return m * p;
  return 10 * p;
}

/** Shared canvas sizing and axis drawing. */
abstract class Chart {
  protected readonly ctx: CanvasRenderingContext2D;
  protected w = 0;
  protected h = 0;
  protected dpr = 1;
  protected readonly left: number = 46;
  protected readonly right = 10;
  protected readonly top = 20;
  protected readonly bottom = 30;
  protected readonly canvas: HTMLCanvasElement;

  constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas;
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("2D canvas is not available");
    this.ctx = ctx;
  }

  resize(): boolean {
    const dpr = window.devicePixelRatio || 1;
    const w = this.canvas.clientWidth;
    const h = this.canvas.clientHeight;
    if (w === this.w && h === this.h && dpr === this.dpr) return false;
    this.w = w;
    this.h = h;
    this.dpr = dpr;
    this.canvas.width = Math.round(w * dpr);
    this.canvas.height = Math.round(h * dpr);
    this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    return true;
  }

  protected get pw(): number {
    return this.w - this.left - this.right;
  }

  protected get ph(): number {
    return this.h - this.top - this.bottom;
  }

  protected clear(): void {
    this.ctx.fillStyle = "#ffffff";
    this.ctx.fillRect(0, 0, this.w, this.h);
  }

  /** Axis frame with ticks; x and y map data to pixels. */
  protected axes(
    x: { min: number; max: number; label: string; ticks?: number[]; fmt?: (v: number) => string },
    y: { min: number; max: number; label: string; ticks?: number[]; fmt?: (v: number) => string },
    grid = true,
  ): void {
    const ctx = this.ctx;
    const L = this.left;
    const T = this.top;
    const R = this.left + this.pw;
    const B = this.top + this.ph;
    const xs = x.ticks ?? this.ticks(x.min, x.max, 6);
    const ys = y.ticks ?? this.ticks(y.min, y.max, 4);
    const fx = x.fmt ?? ((v: number) => String(Math.round(v * 100) / 100));
    const fy = y.fmt ?? ((v: number) => String(Math.round(v * 100) / 100));
    ctx.lineWidth = 1;
    if (grid) {
      ctx.strokeStyle = GRID;
      ctx.beginPath();
      for (const t of xs) {
        const px = Math.round(this.sx(t, x)) + 0.5;
        if (px > L + 1 && px < R - 1) {
          ctx.moveTo(px, T);
          ctx.lineTo(px, B);
        }
      }
      for (const t of ys) {
        const py = Math.round(this.sy(t, y)) + 0.5;
        if (py > T + 1 && py < B - 1) {
          ctx.moveTo(L, py);
          ctx.lineTo(R, py);
        }
      }
      ctx.stroke();
    }
    ctx.strokeStyle = INK;
    ctx.beginPath();
    ctx.moveTo(L + 0.5, T);
    ctx.lineTo(L + 0.5, B + 0.5);
    ctx.lineTo(R, B + 0.5);
    for (const t of xs) {
      const px = Math.round(this.sx(t, x)) + 0.5;
      ctx.moveTo(px, B);
      ctx.lineTo(px, B + 4);
    }
    for (const t of ys) {
      const py = Math.round(this.sy(t, y)) + 0.5;
      ctx.moveTo(L - 4, py);
      ctx.lineTo(L, py);
    }
    ctx.stroke();
    ctx.fillStyle = INK;
    ctx.font = `10px ${MONO}`;
    ctx.textAlign = "center";
    ctx.textBaseline = "top";
    for (const t of xs) ctx.fillText(fx(t), this.sx(t, x), B + 6);
    ctx.textAlign = "right";
    ctx.textBaseline = "middle";
    for (const t of ys) ctx.fillText(fy(t), L - 7, this.sy(t, y));
    ctx.font = `11px ${FONT}`;
    ctx.textAlign = "right";
    ctx.textBaseline = "alphabetic";
    ctx.fillText(x.label, R, this.h - 2);
    ctx.textAlign = "start";
    ctx.textBaseline = "alphabetic";
    if (y.label) ctx.fillText(y.label, 4, 11);
  }

  protected ticks(min: number, max: number, count: number): number[] {
    const step = niceStep(max - min, count);
    const out: number[] = [];
    for (let v = Math.ceil(min / step) * step; v <= max + 1e-9; v += step) out.push(Math.round(v * 1e6) / 1e6);
    return out;
  }

  protected sx(v: number, a: { min: number; max: number }): number {
    return this.left + ((v - a.min) / (a.max - a.min)) * this.pw;
  }

  protected sy(v: number, a: { min: number; max: number }): number {
    return this.top + this.ph - ((v - a.min) / (a.max - a.min)) * this.ph;
  }
}

/**
 * Time-space diagram: each column is one snapshot of the road. The shade is the speed field,
 * interpolated between neighbouring vehicles (light: fast, dark: slow); thin black lines are the
 * trajectories of every tenth vehicle, flat where it stands still.
 */
export class SpaceTimeChart extends Chart {
  private buf: HTMLCanvasElement = document.createElement("canvas");
  private bctx: CanvasRenderingContext2D = this.buf.getContext("2d") as CanvasRenderingContext2D;
  private head = -1;
  private count = 0;
  private times: number[] = [];
  private column: ImageData | null = null;
  private trails = new Map<number, number>();
  length = 1;
  sampleEvery = 2;
  speedScale = 30;

  reset(length: number, sampleEvery: number, speedScale: number): void {
    this.resize();
    this.length = length;
    this.sampleEvery = sampleEvery;
    this.speedScale = speedScale;
    const cols = Math.max(10, Math.round(this.pw));
    const rows = Math.max(10, Math.round(this.ph * this.dpr));
    this.buf.width = cols;
    this.buf.height = rows;
    this.bctx.fillStyle = "#ffffff";
    this.bctx.fillRect(0, 0, cols, rows);
    this.column = this.bctx.createImageData(1, rows);
    this.head = -1;
    this.count = 0;
    this.times = new Array<number>(cols).fill(NaN);
    this.trails = new Map();
  }

  /**
   * Add one column. xs must be sorted ascending (m from the start of the road), vs the matching
   * speeds (m/s). On a ring the road wraps; on an open road, gaps longer than 250 m stay blank.
   */
  push(time: number, xs: Float64Array, vs: Float64Array, ids: Int32Array, n: number, periodic: boolean): void {
    const cols = this.buf.width;
    const rows = this.buf.height;
    const img = this.column;
    if (!img) return;
    this.head = (this.head + 1) % cols;
    this.count = Math.min(cols, this.count + 1);
    this.times[this.head] = time;
    const px = img.data;
    const L = this.length;
    let j = 0;
    for (let r = rows - 1; r >= 0; r--) {
      const x = ((rows - 1 - r + 0.5) / rows) * L;
      while (j < n && (xs[j] as number) < x) j++;
      let rgb: readonly [number, number, number] = WHITE;
      if (n > 0) {
        let ia = j;
        let ib = j - 1;
        let xa: number;
        let xb: number;
        if (periodic) {
          ia = j % n;
          ib = (j - 1 + n) % n;
          xa = (xs[ia] as number) + (j >= n ? L : 0);
          xb = (xs[ib] as number) - (j === 0 ? L : 0);
        } else {
          xa = j < n ? (xs[ia] as number) : Infinity;
          xb = j > 0 ? (xs[ib] as number) : -Infinity;
        }
        if (xa - xb < 250) {
          const w = xa > xb ? (x - xb) / (xa - xb) : 0;
          const v = (vs[ib] as number) + ((vs[ia] as number) - (vs[ib] as number)) * w;
          rgb = FIELD[Math.min(FIELD.length - 1, Math.max(0, Math.floor((v / this.speedScale) * FIELD.length)))] as readonly [number, number, number];
        }
      }
      const o = r * 4;
      px[o] = rgb[0];
      px[o + 1] = rgb[1];
      px[o + 2] = rgb[2];
      px[o + 3] = 255;
    }
    this.bctx.putImageData(img, this.head, 0);
    // Trajectories: a segment from the previous column for every tenth vehicle (by id).
    const c = this.bctx;
    c.strokeStyle = "rgba(17, 17, 17, 0.8)";
    c.lineWidth = Math.max(1, this.dpr * 0.8);
    c.beginPath();
    const next = new Map<number, number>();
    for (let i = 0; i < n; i++) {
      const id = ids[i] as number;
      if (id % 10 !== 0) continue;
      const y = (1 - (xs[i] as number) / L) * (rows - 1);
      const prev = this.trails.get(id);
      if (prev !== undefined && this.head > 0 && Math.abs(prev - y) < rows / 2) {
        c.moveTo(this.head - 0.5, prev);
        c.lineTo(this.head + 0.5, y);
      }
      next.set(id, y);
    }
    c.stroke();
    this.trails = next;
  }

  draw(): void {
    this.clear();
    const ctx = this.ctx;
    const cols = this.buf.width;
    const span = cols * this.sampleEvery;
    const now = this.head >= 0 ? (this.times[this.head] as number) : 0;
    const t0 = now - span;
    if (this.count > 0) {
      ctx.imageSmoothingEnabled = false;
      const right = cols - 1 - this.head;
      const L = this.left;
      const T = this.top;
      const H = this.ph;
      if (right > 0) ctx.drawImage(this.buf, this.head + 1, 0, right, this.buf.height, L, T, right, H);
      ctx.drawImage(this.buf, 0, 0, this.head + 1, this.buf.height, L + right, T, this.head + 1, H);
    }
    const step = niceStep(span / 60, 5);
    const ticks: number[] = [];
    for (let m = Math.ceil(Math.max(0, t0) / 60 / step) * step; m <= now / 60 + 1e-9; m += step) ticks.push(m);
    this.axes(
      { min: t0 / 60, max: now / 60, label: "time (min)", ticks, fmt: (v) => (Math.round(v * 10) / 10).toString() },
      { min: 0, max: this.length / 1000, label: "position (km)" },
      false,
    );
  }
}

export interface FdPoint {
  readonly rho: number;
  readonly q: number;
  readonly v: number;
}

/** Flow-density scatter (Edie's definitions on road sections) over the equilibrium curve. */
export class FlowDensityChart extends Chart {
  private points: Array<FdPoint & { age: number }> = [];
  private curve: Array<[number, number]> = [];
  private average: FdPoint | null = null;
  rhoMax = 145;
  qMax = 2400;
  speedScale = 30;

  reset(rhoMax: number, qMax: number, speedScale: number): void {
    this.resize();
    this.points = [];
    this.average = null;
    this.rhoMax = rhoMax;
    this.qMax = qMax;
    this.speedScale = speedScale;
  }

  setCurve(curve: Array<[number, number]>): void {
    this.curve = curve;
  }

  add(points: readonly FdPoint[]): void {
    for (const p of this.points) p.age++;
    for (const p of points) this.points.push({ ...p, age: 0 });
    this.points = this.points.filter((p) => p.age < 12);
  }

  setAverage(p: FdPoint | null): void {
    this.average = p;
  }

  draw(): void {
    this.clear();
    const x = { min: 0, max: this.rhoMax, label: "density (veh/km/lane)" };
    const y = { min: 0, max: this.qMax, label: "flow (veh/h/lane)" };
    this.axes(x, y);
    const ctx = this.ctx;
    ctx.save();
    ctx.beginPath();
    ctx.rect(this.left, this.top, this.pw, this.ph);
    ctx.clip();
    ctx.strokeStyle = INK;
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    this.curve.forEach(([r, q], i) => (i === 0 ? ctx.moveTo(this.sx(r, x), this.sy(q, y)) : ctx.lineTo(this.sx(r, x), this.sy(q, y))));
    ctx.stroke();
    for (const p of [...this.points].sort((a, b) => b.age - a.age)) {
      ctx.globalAlpha = Math.max(0.15, 1 - p.age / 12);
      ctx.fillStyle = TICKS[bucket(p.v, this.speedScale)] as string;
      ctx.beginPath();
      ctx.arc(this.sx(p.rho, x), this.sy(p.q, y), 2.6, 0, 2 * Math.PI);
      ctx.fill();
    }
    ctx.globalAlpha = 1;
    if (this.average) {
      const ax = this.sx(this.average.rho, x);
      const ay = this.sy(this.average.q, y);
      ctx.strokeStyle = INK;
      ctx.lineWidth = 1.4;
      ctx.strokeRect(ax - 4.5, ay - 4.5, 9, 9);
    }
    ctx.restore();
  }
}

/** Signal timing diagram: one row per signal group, green as a solid bar, amber grey. */
export class SignalTimingChart extends Chart {
  protected override readonly left = 62;
  private rows: string[] = [];
  private history: Array<Uint8Array> = [];
  private times: number[] = [];
  private readonly keep = 180;

  reset(labels: string[]): void {
    this.resize();
    this.rows = labels;
    this.history = [];
    this.times = [];
  }

  /** states: 0 red, 1 amber, 2 green per row. */
  push(time: number, states: Uint8Array): void {
    this.history.push(states);
    this.times.push(time);
    if (this.history.length > this.keep) {
      this.history.shift();
      this.times.shift();
    }
  }

  draw(): void {
    this.clear();
    const now = this.times.length ? (this.times[this.times.length - 1] as number) : 0;
    const t0 = now - this.keep;
    const x = { min: t0 / 60, max: now / 60, label: "time (min)" };
    const ctx = this.ctx;
    const n = this.rows.length;
    const rowH = n ? this.ph / n : this.ph;
    const colW = this.pw / this.keep;
    ctx.font = `10px ${MONO}`;
    ctx.textBaseline = "middle";
    ctx.textAlign = "right";
    for (let r = 0; r < n; r++) {
      const yMid = this.top + (r + 0.5) * rowH;
      ctx.fillStyle = r % 2 === 0 ? INK : MUTED;
      ctx.fillText(this.rows[r] as string, this.left - 6, yMid);
      ctx.strokeStyle = GRID;
      ctx.beginPath();
      ctx.moveTo(this.left, Math.round(yMid) + 0.5);
      ctx.lineTo(this.left + this.pw, Math.round(yMid) + 0.5);
      ctx.stroke();
      const barH = Math.max(2, Math.min(6, rowH * 0.5));
      this.history.forEach((states, i) => {
        const s = states[r] ?? 0;
        if (s === 0) return;
        ctx.fillStyle = s === 2 ? INK : "#a3a3a3";
        const px = this.left + (this.keep - this.history.length + i) * colW;
        ctx.fillRect(px, yMid - barH / 2, colW + 0.4, barH);
      });
    }
    ctx.textAlign = "start";
    this.axes({ ...x, fmt: (v) => (Math.round(v * 10) / 10).toString() }, { min: 0, max: 1, label: "", ticks: [] }, false);
  }
}

/** Cumulative arrivals and departures: the vertical gap is the number of vehicles inside. */
export class CumulativeChart extends Chart {
  private arr: Array<[number, number]> = [];
  private dep: Array<[number, number]> = [];
  private readonly window = 1200;

  reset(): void {
    this.resize();
    this.arr = [];
    this.dep = [];
  }

  push(time: number, arrivals: number, departures: number): void {
    this.arr.push([time, arrivals]);
    this.dep.push([time, departures]);
    while (this.arr.length > 0 && (this.arr[0] as [number, number])[0] < time - this.window) {
      this.arr.shift();
      this.dep.shift();
    }
  }

  draw(): void {
    this.clear();
    const first = this.arr[0];
    const last = this.arr[this.arr.length - 1];
    const t1 = last ? last[0] : 0;
    const t0 = Math.max(0, t1 - this.window);
    const base = first ? Math.min(first[1], (this.dep[0] as [number, number])[1]) : 0;
    const top = last ? Math.max(10, last[1] - base) : 10;
    const x = { min: t0 / 60, max: Math.max(t0 + 60, t1) / 60, label: "time (min)" };
    const y = { min: 0, max: top * 1.08, label: `vehicles counted since ${Math.round(t0 / 60)} min` };
    this.axes(x, y);
    const ctx = this.ctx;
    const line = (pts: Array<[number, number]>, color: string, width: number): void => {
      ctx.strokeStyle = color;
      ctx.lineWidth = width;
      ctx.beginPath();
      pts.forEach(([t, c], i) => {
        const px = this.sx(t / 60, x);
        const py = this.sy(c - base, y);
        if (i === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      });
      ctx.stroke();
    };
    // Shade the gap: vehicles inside the network.
    if (this.arr.length > 1) {
      ctx.fillStyle = "#f0f0f0";
      ctx.beginPath();
      this.arr.forEach(([t, c], i) => (i === 0 ? ctx.moveTo(this.sx(t / 60, x), this.sy(c - base, y)) : ctx.lineTo(this.sx(t / 60, x), this.sy(c - base, y))));
      for (let i = this.dep.length - 1; i >= 0; i--) {
        const [t, c] = this.dep[i] as [number, number];
        ctx.lineTo(this.sx(t / 60, x), this.sy(c - base, y));
      }
      ctx.closePath();
      ctx.fill();
    }
    line(this.arr, INK, 1.4);
    line(this.dep, ACCENT_INK, 1.4);
    ctx.font = `11px ${FONT}`;
    ctx.fillStyle = INK;
    ctx.fillText("arrived at an entry", this.left + 8, this.top + 14);
    ctx.fillStyle = ACCENT_INK;
    ctx.fillText("left the network", this.left + 8, this.top + 29);
  }
}

/** The speed legend: a horizontal ramp with km/h ticks. */
export function drawLegend(canvas: HTMLCanvasElement, maxKmh: number): void {
  const dpr = window.devicePixelRatio || 1;
  const w = canvas.clientWidth;
  const h = canvas.clientHeight;
  canvas.width = Math.round(w * dpr);
  canvas.height = Math.round(h * dpr);
  const ctx = canvas.getContext("2d");
  if (!ctx) return;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, w, h);
  const x0 = 8;
  const barW = w - 2 * x0 - 8;
  const cw = barW / BUCKETS;
  for (let k = 0; k < BUCKETS; k++) {
    ctx.fillStyle = TICKS[k] as string;
    ctx.fillRect(x0 + k * cw, 4, cw + 0.5, 9);
  }
  ctx.strokeStyle = INK;
  ctx.lineWidth = 0.8;
  ctx.strokeRect(x0, 4, barW, 9);
  ctx.fillStyle = INK;
  ctx.font = `10px ${MONO}`;
  ctx.textAlign = "center";
  ctx.textBaseline = "top";
  const step = maxKmh > 80 ? 20 : 10;
  for (let v = 0; v <= maxKmh + 1e-9; v += step) {
    const px = x0 + (v / maxKmh) * barW;
    ctx.fillRect(px - 0.4, 13, 0.8, 3);
    ctx.fillText(String(v), px, 18);
  }
}
