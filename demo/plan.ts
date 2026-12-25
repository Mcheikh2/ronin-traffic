/**
 * Plan view: roads as black linework, each vehicle as a short tick across its lane, shaded by
 * speed. Lanes are drawn wider than to scale so ticks stay legible; positions along the road are
 * to scale (see the scale bar).
 */
import { poseAt, type Lane, type Link, type Vehicle } from "../src/index.ts";
import { rampTable } from "./ramp.ts";
import type { View } from "./views.ts";

const BUCKETS = 24;
const TICKS = rampTable(BUCKETS, "tick");
const INK = "#111111";
const FONT = "'Fira Sans', 'Helvetica Neue', Arial, sans-serif";
const MONO = "'Fira Mono', Consolas, monospace";

interface Win {
  readonly label: string;
  readonly minX: number;
  readonly minY: number;
  readonly maxX: number;
  readonly maxY: number;
  readonly rx: number;
  readonly ry: number;
  readonly rw: number;
  readonly rh: number;
  readonly scale: number;
  readonly ox: number;
  readonly oy: number;
  readonly lanePx: number;
}

function niceLength(target: number): number {
  const p = Math.pow(10, Math.floor(Math.log10(target)));
  for (const m of [1, 2, 5, 10]) if (m * p >= target) return m * p;
  return 10 * p;
}

export class PlanView {
  private readonly ctx: CanvasRenderingContext2D;
  private wins: Win[] = [];
  private cssW = 0;
  private cssH = 0;

  private readonly canvas: HTMLCanvasElement;

  constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas;
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("2D canvas is not available");
    this.ctx = ctx;
  }

  /** Match the backing store to the element size; returns true when it changed. */
  resize(): boolean {
    const dpr = window.devicePixelRatio || 1;
    const w = this.canvas.clientWidth;
    const h = this.canvas.clientHeight;
    if (w === this.cssW && h === this.cssH && this.canvas.width === Math.round(w * dpr)) return false;
    this.cssW = w;
    this.cssH = h;
    this.canvas.width = Math.round(w * dpr);
    this.canvas.height = Math.round(h * dpr);
    this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    return true;
  }

  layout(view: View): void {
    this.resize();
    const W = this.cssW;
    const H = this.cssH;
    const m = 14;
    const n = view.windows.length;
    const rects =
      n === 1
        ? [{ x: m, y: m, w: W - 2 * m, h: H - 2 * m }]
        : [
            { x: m, y: m + 18, w: W - 2 * m, h: Math.round(H * 0.34) - 18 },
            { x: m, y: Math.round(H * 0.34) + m + 26, w: W - 2 * m, h: H - Math.round(H * 0.34) - 2 * m - 26 },
          ];
    this.wins = view.windows.map((wd, i) => {
      const r = rects[i] ?? rects[0]!;
      const scale = Math.min(r.w / (wd.maxX - wd.minX), r.h / (wd.maxY - wd.minY));
      const ox = r.x + (r.w - (wd.maxX - wd.minX) * scale) / 2;
      const oy = r.y + (r.h - (wd.maxY - wd.minY) * scale) / 2;
      const lanePx = wd.lanePx ?? Math.min(14, Math.max(7, 3.5 * scale));
      return { ...wd, rx: r.x, ry: r.y, rw: r.w, rh: r.h, scale, ox, oy, lanePx };
    });
  }

  draw(view: View): void {
    const ctx = this.ctx;
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, this.cssW, this.cssH);
    this.wins.forEach((w, i) => {
      ctx.save();
      ctx.beginPath();
      ctx.rect(w.rx, w.ry, w.rw, w.rh);
      ctx.clip();
      for (const link of view.links) this.drawRoad(w, link);
      for (const link of view.links) this.drawSignal(w, link);
      this.drawVehicles(w, view);
      if (view.perturbed) this.drawMarker(w, view.perturbed);
      ctx.restore();
      if (w.label) {
        ctx.fillStyle = INK;
        ctx.font = `500 12px ${FONT}`;
        ctx.textBaseline = "alphabetic";
        ctx.fillText(w.label, w.rx, w.ry - 6);
      }
      if (i === 0 && this.wins.length > 1) {
        const z = this.wins[1] as Win;
        const a = this.toScreen(w, z.minX, z.minY);
        const b = this.toScreen(w, z.maxX, z.maxY);
        ctx.strokeStyle = INK;
        ctx.lineWidth = 0.8;
        ctx.setLineDash([3, 3]);
        ctx.strokeRect(a.x, a.y, b.x - a.x, b.y - a.y);
        ctx.setLineDash([]);
      }
      this.drawScaleBar(w);
    });
  }

  private toScreen(w: Win, x: number, y: number): { x: number; y: number } {
    return { x: w.ox + (x - w.minX) * w.scale, y: w.oy + (y - w.minY) * w.scale };
  }

  private samples(link: Link, from: number, to: number, w: Win): number[] {
    const out: number[] = [];
    const curved = link.geometry.kind !== "line";
    const step = curved ? Math.max(2, 3 / w.scale) : Math.max(to - from, 1e-6);
    for (let s = from; s < to; s += step) out.push(s);
    out.push(to);
    return out;
  }

  /** Point on a lane-edge or lane-centre line, `offset` in lane widths (left positive). */
  private point(w: Win, link: Link, s: number, offset: number): { x: number; y: number } {
    const p = poseAt(link, s, 0);
    const q = this.toScreen(w, p.x, p.y);
    const nx = Math.sin(p.heading);
    const ny = -Math.cos(p.heading);
    return { x: q.x + nx * offset * w.lanePx, y: q.y + ny * offset * w.lanePx };
  }

  private drawRoad(w: Win, link: Link): void {
    const ctx = this.ctx;
    const n = link.lanes.length;
    // Road surface, lane by lane (an acceleration lane only exists over part of the link).
    ctx.lineCap = "butt";
    for (const lane of link.lanes) {
      const pts = this.samples(link, lane.start, lane.end, w).map((s) => this.point(w, link, s, lane.index - (n - 1) / 2));
      ctx.strokeStyle = "#f2f2f2";
      ctx.lineWidth = w.lanePx;
      this.polyline(pts);
    }
    // Lane edges: solid where only one side has a lane, dashed between two lanes.
    const exists = (lane: Lane | undefined, s: number): boolean => !!lane && s >= lane.start - 1e-6 && s <= lane.end + 1e-6;
    for (let j = 0; j <= n; j++) {
      const below = link.lanes[j - 1];
      const above = link.lanes[j];
      const ss = this.samples(link, 0, link.length, w);
      let run: Array<{ x: number; y: number }> = [];
      let mode = "";
      const flush = (): void => {
        if (run.length > 1 && mode !== "none") {
          ctx.strokeStyle = mode === "solid" ? INK : "#8a8a8a";
          ctx.lineWidth = mode === "solid" ? 1 : 0.8;
          ctx.setLineDash(mode === "solid" ? [] : [5, 5]);
          this.polyline(run);
          ctx.setLineDash([]);
        }
      };
      for (const s of ss) {
        const a = exists(below, s);
        const b = exists(above, s);
        const m = a && b ? "dashed" : a || b ? "solid" : "none";
        const p = this.point(w, link, s, j - n / 2);
        if (m !== mode) {
          if (run.length) run.push(p);
          flush();
          run = [p];
          mode = m;
        } else run.push(p);
      }
      flush();
    }
  }

  private polyline(pts: ReadonlyArray<{ x: number; y: number }>): void {
    const ctx = this.ctx;
    ctx.beginPath();
    pts.forEach((p, i) => (i === 0 ? ctx.moveTo(p.x, p.y) : ctx.lineTo(p.x, p.y)));
    ctx.stroke();
  }

  private drawSignal(w: Win, link: Link): void {
    const head = link.signal;
    if (!head) return;
    const state = head.controller.state(head.group);
    const n = link.lanes.length;
    const a = this.point(w, link, link.length - 0.5, -n / 2);
    const b = this.point(w, link, link.length - 0.5, n / 2);
    const ctx = this.ctx;
    ctx.lineCap = "butt";
    if (state === "red") {
      ctx.strokeStyle = INK;
      ctx.lineWidth = 3.2;
    } else if (state === "amber") {
      ctx.strokeStyle = "#9a9a9a";
      ctx.lineWidth = 3.2;
    } else {
      ctx.strokeStyle = INK;
      ctx.lineWidth = 0.8;
    }
    ctx.beginPath();
    ctx.moveTo(a.x, a.y);
    ctx.lineTo(b.x, b.y);
    ctx.stroke();
  }

  private drawVehicles(w: Win, view: View): void {
    const ctx = this.ctx;
    const cars: Path2D[] = Array.from({ length: BUCKETS }, () => new Path2D());
    const trucks: Path2D[] = Array.from({ length: BUCKETS }, () => new Path2D());
    const half = 0.39 * w.lanePx;
    const margin = 20 / w.scale;
    for (const link of view.links) {
      const n = link.lanes.length;
      for (const lane of link.lanes) {
        const off = (lane.index - (n - 1) / 2) * w.lanePx;
        for (const veh of lane.vehicles) {
          const s = Math.max(0, veh.x - veh.length / 2);
          const p = poseAt(link, s, 0);
          if (p.x < w.minX - margin || p.x > w.maxX + margin || p.y < w.minY - margin || p.y > w.maxY + margin) continue;
          const q = this.toScreen(w, p.x, p.y);
          const nx = Math.sin(p.heading);
          const ny = -Math.cos(p.heading);
          const cx = q.x + nx * off;
          const cy = q.y + ny * off;
          const k = Math.min(BUCKETS - 1, Math.max(0, Math.floor((veh.v / view.speedScale) * BUCKETS)));
          const path = (veh.kind === "truck" ? trucks : cars)[k] as Path2D;
          path.moveTo(cx - nx * half, cy - ny * half);
          path.lineTo(cx + nx * half, cy + ny * half);
        }
      }
    }
    ctx.lineCap = "butt";
    for (let k = 0; k < BUCKETS; k++) {
      ctx.strokeStyle = TICKS[k] as string;
      ctx.lineWidth = w.lanePx >= 12 ? 2.4 : 1.9;
      ctx.stroke(cars[k] as Path2D);
      ctx.lineWidth = w.lanePx >= 12 ? 4.4 : 3.6;
      ctx.stroke(trucks[k] as Path2D);
    }
  }

  /** A small caret beside the vehicle that received the initial disturbance. */
  private drawMarker(w: Win, veh: Vehicle): void {
    const link = veh.link;
    const n = link.lanes.length;
    const p = this.point(w, link, Math.max(0, veh.x - veh.length / 2), veh.lane - (n - 1) / 2 - 1.1);
    const ctx = this.ctx;
    ctx.fillStyle = INK;
    ctx.beginPath();
    ctx.arc(p.x, p.y, 2.2, 0, 2 * Math.PI);
    ctx.fill();
  }

  private drawScaleBar(w: Win): void {
    const ctx = this.ctx;
    const len = niceLength(90 / w.scale);
    const px = len * w.scale;
    const x = w.rx + 2;
    const y = w.ry + w.rh - 8;
    ctx.strokeStyle = INK;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(x, y - 4);
    ctx.lineTo(x, y);
    ctx.lineTo(x + px, y);
    ctx.lineTo(x + px, y - 4);
    ctx.stroke();
    ctx.fillStyle = INK;
    ctx.font = `10.5px ${MONO}`;
    ctx.textBaseline = "alphabetic";
    ctx.fillText(len >= 1000 ? `${len / 1000} km` : `${len} m`, x + px + 6, y);
  }
}
