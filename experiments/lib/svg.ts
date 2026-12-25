/**
 * Small SVG chart writer in the style of a traffic engineering report: white ground, black
 * linework, thin grey grid, black markers, red reserved for the measured series that matter.
 * No dependencies; every chart in docs/RESULTS.md is drawn by this file from measured data.
 */

export interface Axis {
  readonly label: string;
  readonly min: number;
  readonly max: number;
  readonly log?: boolean;
  readonly ticks?: readonly number[];
  readonly format?: (v: number) => string;
}

export type Marker = "dot" | "circle" | "square" | "open-square" | "triangle" | "open-triangle" | "cross" | "none";

export interface Series {
  readonly label?: string;
  readonly data: ReadonlyArray<readonly [number, number]>;
  /** Line through the points; false for markers only. */
  readonly line?: { readonly color?: string; readonly width?: number; readonly dash?: string } | false;
  readonly marker?: Marker;
  readonly color?: string;
  readonly markerSize?: number;
  /** Vertical error bars [low, high] per point. */
  readonly errors?: ReadonlyArray<readonly [number, number]>;
  /** Break the line where consecutive x values jump by more than this (e.g. ring wrap). */
  readonly breakAbove?: number;
}

export interface Band {
  readonly axis: "x" | "y";
  readonly from: number;
  readonly to: number;
  readonly label?: string;
}

export interface RefLine {
  readonly axis: "x" | "y";
  readonly value: number;
  readonly label?: string;
  readonly dash?: string;
  readonly color?: string;
  /** Draw only between these data values along the other axis. */
  readonly from?: number;
  readonly to?: number;
  /** Show in the legend with this text instead of an inline label. */
  readonly legend?: string;
}

export interface Note {
  readonly x: number;
  readonly y: number;
  readonly text: string;
  readonly anchor?: "start" | "middle" | "end";
  readonly dx?: number;
  readonly dy?: number;
}

export interface Panel {
  readonly title?: string;
  readonly x: Axis;
  readonly y: Axis;
  readonly series: readonly Series[];
  readonly bands?: readonly Band[];
  readonly refLines?: readonly RefLine[];
  readonly notes?: readonly Note[];
  readonly legend?: "top-left" | "top-right" | "bottom-left" | "bottom-right" | "none";
  /** Top-left corner of the legend in data coordinates (overrides `legend`). */
  readonly legendAt?: readonly [number, number];
  /** A raster (data URI) stretched over the plot area, drawn under the series. */
  readonly image?: string;
}

export interface ColorBar {
  readonly label: string;
  readonly min: number;
  readonly max: number;
  readonly colors: readonly string[];
  readonly ticks: readonly number[];
}

export interface Figure {
  readonly id: string;
  readonly width: number;
  readonly height: number;
  readonly title: string;
  readonly subtitle?: string;
  readonly panels: readonly Panel[];
  readonly footnote?: readonly string[];
  readonly colorBar?: ColorBar;
}

const FONT = "'Fira Sans', 'Helvetica Neue', Arial, sans-serif";
const MONO = "'Fira Mono', Consolas, monospace";
const INK = "#111111";
const MUTED = "#555555";
const GRID = "#e9e9e9";

export function esc(s: string): string {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

const f2 = (v: number): string => (Math.round(v * 100) / 100).toString();

/** Round tick values: 1, 2 or 5 times a power of ten, about `count` of them. */
export function niceTicks(min: number, max: number, count = 6): number[] {
  const span = max - min;
  if (!(span > 0)) return [min];
  const raw = span / count;
  const pow = Math.pow(10, Math.floor(Math.log10(raw)));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * pow).find((s) => span / s <= count) ?? 10 * pow;
  const out: number[] = [];
  for (let v = Math.ceil(min / step - 1e-9) * step; v <= max + step * 1e-9; v += step) out.push(Math.abs(v) < step * 1e-9 ? 0 : v);
  return out;
}

function logTicks(min: number, max: number): number[] {
  const out: number[] = [];
  for (let e = Math.ceil(Math.log10(min) - 1e-9); e <= Math.floor(Math.log10(max) + 1e-9); e++) out.push(Math.pow(10, e));
  return out;
}

function defaultFormat(v: number): string {
  if (v === 0) return "0";
  const a = Math.abs(v);
  if (a >= 1e5 || a < 0.01) {
    const e = Math.floor(Math.log10(a));
    const m = v / Math.pow(10, e);
    return Math.abs(m - 1) < 1e-9 ? `1e${e}` : `${f2(m)}e${e}`;
  }
  if (a >= 1000) return v.toLocaleString("en-US", { maximumFractionDigits: 0 });
  return Number(v.toPrecision(3)).toString();
}

/**
 * Tick labels for an axis. Linear axes use defaultFormat. Log axes use plain numbers when every
 * tick lies in [0.001, 1e6), otherwise powers of ten written as "10^e" (drawn with a superscript).
 */
function axisFormat(axis: Axis, ticks: readonly number[]): (v: number) => string {
  if (axis.format) return axis.format;
  if (!axis.log) return defaultFormat;
  const shown = ticks.filter((t) => t >= axis.min - 1e-12 && t <= axis.max + 1e-12);
  const plain = shown.every((t) => t >= 1e-3 && t < 1e6);
  if (plain) return (v) => (v >= 1000 ? v.toLocaleString("en-US", { maximumFractionDigits: 0 }) : Number(v.toPrecision(3)).toString());
  return (v) => {
    const e = Math.round(Math.log10(v));
    return Math.abs(v - Math.pow(10, e)) <= 1e-9 * v ? `10^${e}` : defaultFormat(v);
  };
}

/** SVG text content for a tick label; "10^e" becomes 10 with a raised exponent. */
function tickText(label: string): string {
  const m = /^10\^(-?\d+)$/.exec(label);
  if (!m) return esc(label);
  const e = (m[1] ?? "").replace("-", "\u2212");
  return `10<tspan dy="-4.5" font-size="8">${e}</tspan>`;
}

function scale(axis: Axis, lo: number, hi: number): (v: number) => number {
  if (axis.log) {
    const a = Math.log10(axis.min);
    const b = Math.log10(axis.max);
    return (v) => lo + ((Math.log10(Math.max(v, 1e-300)) - a) / (b - a)) * (hi - lo);
  }
  return (v) => lo + ((v - axis.min) / (axis.max - axis.min)) * (hi - lo);
}

function marker(kind: Marker, x: number, y: number, r: number, color: string): string {
  const X = f2(x);
  const Y = f2(y);
  switch (kind) {
    case "dot":
      return `<circle cx="${X}" cy="${Y}" r="${f2(r)}" fill="${color}"/>`;
    case "circle":
      return `<circle cx="${X}" cy="${Y}" r="${f2(r)}" fill="#fff" stroke="${color}" stroke-width="1.2"/>`;
    case "square":
      return `<rect x="${f2(x - r)}" y="${f2(y - r)}" width="${f2(2 * r)}" height="${f2(2 * r)}" fill="${color}"/>`;
    case "open-square":
      return `<rect x="${f2(x - r)}" y="${f2(y - r)}" width="${f2(2 * r)}" height="${f2(2 * r)}" fill="#fff" stroke="${color}" stroke-width="1.2"/>`;
    case "triangle":
    case "open-triangle": {
      const p = `${f2(x)},${f2(y - 1.25 * r)} ${f2(x + 1.15 * r)},${f2(y + 0.8 * r)} ${f2(x - 1.15 * r)},${f2(y + 0.8 * r)}`;
      return kind === "triangle"
        ? `<polygon points="${p}" fill="${color}"/>`
        : `<polygon points="${p}" fill="#fff" stroke="${color}" stroke-width="1.2"/>`;
    }
    case "cross":
      return `<path d="M${f2(x - r)} ${f2(y - r)}L${f2(x + r)} ${f2(y + r)}M${f2(x - r)} ${f2(y + r)}L${f2(x + r)} ${f2(y - r)}" stroke="${color}" stroke-width="1.3"/>`;
    case "none":
      return "";
  }
}

function renderPanel(p: Panel, x0: number, y0: number, w: number, h: number, uid: string, hatch: string): string {
  const left = x0 + 62;
  const right = x0 + w - 14;
  const top = y0 + (p.title ? 24 : 8);
  const bottom = y0 + h - 44;
  const sx = scale(p.x, left, right);
  const sy = scale(p.y, bottom, top);
  const xt = p.x.ticks ?? (p.x.log ? logTicks(p.x.min, p.x.max) : niceTicks(p.x.min, p.x.max, 7));
  const yt = p.y.ticks ?? (p.y.log ? logTicks(p.y.min, p.y.max) : niceTicks(p.y.min, p.y.max, 6));
  const fx = axisFormat(p.x, xt);
  const fy = axisFormat(p.y, yt);
  const out: string[] = [];
  const clip = `${uid}-clip`;
  out.push(`<clipPath id="${clip}"><rect x="${f2(left)}" y="${f2(top)}" width="${f2(right - left)}" height="${f2(bottom - top)}"/></clipPath>`);
  if (p.title) out.push(`<text x="${f2(x0 + 4)}" y="${f2(y0 + 14)}" font-size="12.5" font-weight="500" fill="${INK}">${esc(p.title)}</text>`);
  if (p.image) {
    out.push(`<image href="${p.image}" x="${f2(left)}" y="${f2(top)}" width="${f2(right - left)}" height="${f2(bottom - top)}" preserveAspectRatio="none"/>`);
  } else {
    for (const t of xt) if (t > p.x.min && t < p.x.max) out.push(`<line x1="${f2(sx(t))}" y1="${f2(top)}" x2="${f2(sx(t))}" y2="${f2(bottom)}" stroke="${GRID}"/>`);
    for (const t of yt) if (t > p.y.min && t < p.y.max) out.push(`<line x1="${f2(left)}" y1="${f2(sy(t))}" x2="${f2(right)}" y2="${f2(sy(t))}" stroke="${GRID}"/>`);
  }
  for (const b of p.bands ?? []) {
    const box =
      b.axis === "x"
        ? { x: sx(Math.max(b.from, p.x.min)), y: top, w: sx(Math.min(b.to, p.x.max)) - sx(Math.max(b.from, p.x.min)), h: bottom - top }
        : { x: left, y: sy(Math.min(b.to, p.y.max)), w: right - left, h: sy(Math.max(b.from, p.y.min)) - sy(Math.min(b.to, p.y.max)) };
    out.push(`<rect x="${f2(box.x)}" y="${f2(box.y)}" width="${f2(box.w)}" height="${f2(box.h)}" fill="url(#${hatch})"/>`);
    if (b.label) out.push(`<text x="${f2(box.x + 5)}" y="${f2(top + 13)}" font-size="10.5" fill="${MUTED}">${esc(b.label)}</text>`);
  }
  out.push(`<g clip-path="url(#${clip})">`);
  for (const r of p.refLines ?? []) {
    const color = r.color ?? MUTED;
    const dash = r.dash ?? "4 3";
    if (r.axis === "y") {
      const a = r.from !== undefined ? sx(r.from) : left;
      const b = r.to !== undefined ? sx(r.to) : right;
      out.push(`<line x1="${f2(a)}" y1="${f2(sy(r.value))}" x2="${f2(b)}" y2="${f2(sy(r.value))}" stroke="${color}" stroke-width="1.2" stroke-dasharray="${dash}"/>`);
    } else {
      const a = r.from !== undefined ? sy(r.from) : bottom;
      const b = r.to !== undefined ? sy(r.to) : top;
      out.push(`<line x1="${f2(sx(r.value))}" y1="${f2(a)}" x2="${f2(sx(r.value))}" y2="${f2(b)}" stroke="${color}" stroke-width="1.2" stroke-dasharray="${dash}"/>`);
    }
  }
  for (const s of p.series) {
    const color = s.color ?? INK;
    if (s.line !== false && s.data.length > 1) {
      const lc = (s.line && s.line.color) ?? color;
      const lw = (s.line && s.line.width) ?? 1.3;
      const dash = s.line && s.line.dash ? ` stroke-dasharray="${s.line.dash}"` : "";
      let d = "";
      let prev: readonly [number, number] | null = null;
      for (const pt of s.data) {
        const jump = prev !== null && s.breakAbove !== undefined && Math.abs(pt[1] - prev[1]) > s.breakAbove;
        d += `${d === "" || jump ? "M" : "L"}${f2(sx(pt[0]))} ${f2(sy(pt[1]))}`;
        prev = pt;
      }
      out.push(`<path d="${d}" fill="none" stroke="${lc}" stroke-width="${lw}"${dash} stroke-linejoin="round"/>`);
    }
    if (s.errors) {
      s.data.forEach((pt, i) => {
        const e = s.errors?.[i];
        if (!e) return;
        const X = f2(sx(pt[0]));
        out.push(`<path d="M${X} ${f2(sy(e[0]))}V${f2(sy(e[1]))}M${f2(sx(pt[0]) - 3)} ${f2(sy(e[0]))}h6M${f2(sx(pt[0]) - 3)} ${f2(sy(e[1]))}h6" stroke="${color}" stroke-width="0.9"/>`);
      });
    }
    const m = s.marker ?? "none";
    if (m !== "none") for (const pt of s.data) out.push(marker(m, sx(pt[0]), sy(pt[1]), s.markerSize ?? 3.2, color));
  }
  out.push(`</g>`);
  // Axes and ticks.
  out.push(`<path d="M${f2(left)} ${f2(top)}V${f2(bottom)}H${f2(right)}" fill="none" stroke="${INK}" stroke-width="1"/>`);
  if (p.image) out.push(`<rect x="${f2(left)}" y="${f2(top)}" width="${f2(right - left)}" height="${f2(bottom - top)}" fill="none" stroke="${INK}" stroke-width="1"/>`);
  for (const t of xt) {
    if (t < p.x.min - 1e-9 || t > p.x.max + 1e-9) continue;
    out.push(`<line x1="${f2(sx(t))}" y1="${f2(bottom)}" x2="${f2(sx(t))}" y2="${f2(bottom + 4)}" stroke="${INK}"/>`);
    out.push(`<text x="${f2(sx(t))}" y="${f2(bottom + 16)}" font-size="10.5" text-anchor="middle" fill="${INK}" font-family="${MONO}">${tickText(fx(t))}</text>`);
  }
  for (const t of yt) {
    if (t < p.y.min - 1e-9 || t > p.y.max + 1e-9) continue;
    out.push(`<line x1="${f2(left - 4)}" y1="${f2(sy(t))}" x2="${f2(left)}" y2="${f2(sy(t))}" stroke="${INK}"/>`);
    out.push(`<text x="${f2(left - 7)}" y="${f2(sy(t) + 3.5)}" font-size="10.5" text-anchor="end" fill="${INK}" font-family="${MONO}">${tickText(fy(t))}</text>`);
  }
  out.push(`<text x="${f2((left + right) / 2)}" y="${f2(bottom + 34)}" font-size="11.5" text-anchor="middle" fill="${INK}">${esc(p.x.label)}</text>`);
  out.push(
    `<text transform="translate(${f2(x0 + 14)} ${f2((top + bottom) / 2)}) rotate(-90)" font-size="11.5" text-anchor="middle" fill="${INK}">${esc(p.y.label)}</text>`,
  );
  for (const r of p.refLines ?? []) {
    if (!r.label) continue;
    if (r.axis === "y") out.push(`<text x="${f2(right - 4)}" y="${f2(sy(r.value) - 4)}" font-size="10.5" text-anchor="end" fill="${r.color ?? MUTED}">${esc(r.label)}</text>`);
    else out.push(`<text x="${f2(sx(r.value) + 4)}" y="${f2(bottom - 6)}" font-size="10.5" fill="${r.color ?? MUTED}">${esc(r.label)}</text>`);
  }
  for (const n of p.notes ?? []) {
    out.push(
      `<text x="${f2(sx(n.x) + (n.dx ?? 0))}" y="${f2(sy(n.y) + (n.dy ?? 0))}" font-size="10.5" text-anchor="${n.anchor ?? "start"}" fill="${INK}">${esc(n.text)}</text>`,
    );
  }
  // Legend.
  const entries: Series[] = [
    ...p.series.filter((s) => s.label),
    ...(p.refLines ?? [])
      .filter((r) => r.legend)
      .map((r): Series => ({ label: r.legend as string, data: [], line: { color: r.color ?? MUTED, dash: r.dash ?? "4 3", width: 1.2 }, marker: "none" })),
  ];
  const pos = p.legend ?? "top-right";
  if (entries.length > 0 && pos !== "none") {
    const lineH = 15;
    const widths = entries.map((s) => 30 + 6 * (s.label as string).length);
    const lw = Math.max(...widths) + 10;
    const lh = entries.length * lineH + 8;
    const lx = p.legendAt ? sx(p.legendAt[0]) : pos.endsWith("left") ? left + 8 : right - lw - 6;
    const ly = p.legendAt ? sy(p.legendAt[1]) : pos.startsWith("top") ? top + 6 : bottom - lh - 6;
    out.push(`<rect x="${f2(lx)}" y="${f2(ly)}" width="${f2(lw)}" height="${f2(lh)}" fill="#ffffff" fill-opacity="0.92"/>`);
    entries.forEach((s, i) => {
      const cy = ly + 11 + i * lineH;
      const color = s.color ?? INK;
      if (s.line !== false) {
        const lc = (s.line && s.line.color) ?? color;
        const dash = s.line && s.line.dash ? ` stroke-dasharray="${s.line.dash}"` : "";
        out.push(`<line x1="${f2(lx + 4)}" y1="${f2(cy)}" x2="${f2(lx + 24)}" y2="${f2(cy)}" stroke="${lc}" stroke-width="${(s.line && s.line.width) ?? 1.3}"${dash}/>`);
      }
      out.push(marker(s.marker ?? "none", lx + 14, cy, 3, color));
      out.push(`<text x="${f2(lx + 30)}" y="${f2(cy + 3.5)}" font-size="10.5" fill="${INK}">${esc(s.label as string)}</text>`);
    });
  }
  return out.join("\n");
}

/** Lay the panels out in one row and wrap them in a titled SVG document. */
export function renderFigure(fig: Figure): string {
  const uid = fig.id.replace(/[^a-z0-9]+/gi, "-");
  const head = fig.subtitle ? 58 : 40;
  const foot = (fig.footnote?.length ?? 0) * 14 + (fig.colorBar ? 46 : 0) + 10;
  const n = fig.panels.length;
  const gap = 18;
  const pw = (fig.width - 16 - gap * (n - 1)) / n;
  const ph = fig.height - head - foot;
  const parts: string[] = [];
  parts.push(
    `<svg xmlns="http://www.w3.org/2000/svg" width="${fig.width}" height="${fig.height}" viewBox="0 0 ${fig.width} ${fig.height}" font-family="${esc(FONT)}" role="img" aria-labelledby="${uid}-title">`,
  );
  parts.push(`<title id="${uid}-title">${esc(fig.title)}</title>`);
  parts.push(
    `<defs><pattern id="${uid}-hatch" width="7" height="7" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><rect width="7" height="7" fill="#ffffff"/><line x1="0" y1="0" x2="0" y2="7" stroke="#d4d4d4" stroke-width="1.4"/></pattern></defs>`,
  );
  parts.push(`<rect width="100%" height="100%" fill="#ffffff"/>`);
  parts.push(`<text x="12" y="22" font-size="15" font-weight="600" fill="${INK}">${esc(fig.title)}</text>`);
  if (fig.subtitle) parts.push(`<text x="12" y="40" font-size="11.5" fill="${MUTED}">${esc(fig.subtitle)}</text>`);
  fig.panels.forEach((p, i) => parts.push(renderPanel(p, 8 + i * (pw + gap), head, pw, ph, `${uid}-p${i}`, `${uid}-hatch`)));
  let y = head + ph + 6;
  if (fig.colorBar) {
    const cb = fig.colorBar;
    const x0 = 70;
    const w = Math.min(360, fig.width - 140);
    const step = w / cb.colors.length;
    cb.colors.forEach((c, i) => parts.push(`<rect x="${f2(x0 + i * step)}" y="${f2(y + 8)}" width="${f2(step + 0.6)}" height="10" fill="${c}"/>`));
    parts.push(`<rect x="${x0}" y="${f2(y + 8)}" width="${f2(w)}" height="10" fill="none" stroke="${INK}" stroke-width="0.8"/>`);
    for (const t of cb.ticks) {
      const tx = x0 + ((t - cb.min) / (cb.max - cb.min)) * w;
      parts.push(`<line x1="${f2(tx)}" y1="${f2(y + 18)}" x2="${f2(tx)}" y2="${f2(y + 22)}" stroke="${INK}"/>`);
      parts.push(`<text x="${f2(tx)}" y="${f2(y + 33)}" font-size="10" text-anchor="middle" fill="${INK}" font-family="${esc(MONO)}">${esc(defaultFormat(t))}</text>`);
    }
    parts.push(`<text x="${f2(x0 + w + 12)}" y="${f2(y + 17)}" font-size="11" fill="${INK}">${esc(cb.label)}</text>`);
    y += 46;
  }
  for (const line of fig.footnote ?? []) {
    y += 14;
    parts.push(`<text x="12" y="${f2(y)}" font-size="10.5" fill="${MUTED}">${esc(line)}</text>`);
  }
  parts.push(`</svg>`);
  return parts.join("\n") + "\n";
}
