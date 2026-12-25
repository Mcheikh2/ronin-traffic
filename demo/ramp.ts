/**
 * The speed colour ramp shared by the live demo and the result charts.
 *
 * One hue (OKLCH hue 27 degrees, a brick red), varying in lightness: stopped vehicles are dark,
 * fast ones light. Lightness carries the meaning, so the ramp still reads in greyscale print and
 * for readers with a red-green colour vision deficiency; red is used because traffic maps already
 * teach readers that red means congestion.
 */

export type Rgb = readonly [number, number, number];

const HUE = 27;

/** OKLCH (L 0..1, C, hue in degrees) to 8-bit sRGB, reducing chroma until the colour fits sRGB. */
export function oklchToRgb(l: number, c: number, hueDeg: number): Rgb {
  const h = (hueDeg * Math.PI) / 180;
  for (let chroma = c; chroma >= 0; chroma -= 0.005) {
    const a = chroma * Math.cos(h);
    const b = chroma * Math.sin(h);
    const l_ = l + 0.3963377774 * a + 0.2158037573 * b;
    const m_ = l - 0.1055613458 * a - 0.0638541728 * b;
    const s_ = l - 0.0894841775 * a - 1.291485548 * b;
    const L3 = l_ * l_ * l_;
    const M3 = m_ * m_ * m_;
    const S3 = s_ * s_ * s_;
    const r = 4.0767416621 * L3 - 3.3077115913 * M3 + 0.2309699292 * S3;
    const g = -1.2684380046 * L3 + 2.6097574011 * M3 - 0.3413193965 * S3;
    const bl = -0.0041960863 * L3 - 0.7034186147 * M3 + 1.707614701 * S3;
    if (r >= -1e-4 && r <= 1.0001 && g >= -1e-4 && g <= 1.0001 && bl >= -1e-4 && bl <= 1.0001) {
      return [encode(r), encode(g), encode(bl)];
    }
  }
  const grey = encode(l * l * l);
  return [grey, grey, grey];
}

function encode(linear: number): number {
  const x = Math.min(1, Math.max(0, linear));
  const s = x <= 0.0031308 ? 12.92 * x : 1.055 * Math.pow(x, 1 / 2.4) - 0.055;
  return Math.round(s * 255);
}

/** Where on the ramp: "tick" stays dark enough to read on white, "field" runs up to near white. */
export type RampVariant = "tick" | "field";

const RANGE: Readonly<Record<RampVariant, readonly [number, number]>> = {
  tick: [0.3, 0.74],
  field: [0.3, 0.96],
};

/** Colour for a speed fraction t (0 = stopped, 1 = the scale's top speed). */
export function rampRgb(t: number, variant: RampVariant = "tick"): Rgb {
  const u = Math.min(1, Math.max(0, Number.isFinite(t) ? t : 0));
  const [l0, l1] = RANGE[variant];
  const l = l0 + (l1 - l0) * u;
  // Chroma peaks in the dark half and falls towards white so the light end does not turn pink.
  const c = variant === "field" ? 0.012 + 0.16 * Math.pow(1 - u, 1.3) : 0.15 * (1 - 0.45 * u);
  return oklchToRgb(l, c, HUE);
}

export function rgbHex(rgb: Rgb): string {
  return "#" + rgb.map((v) => v.toString(16).padStart(2, "0")).join("");
}

/** A lookup table of n colours from stopped to top speed, as CSS hex strings. */
export function rampTable(n: number, variant: RampVariant = "tick"): string[] {
  const out: string[] = [];
  for (let i = 0; i < n; i++) out.push(rgbHex(rampRgb(n === 1 ? 0 : i / (n - 1), variant)));
  return out;
}

/** The darkest ramp colour, used for emphasis in charts (measured series, highlights). */
export const ACCENT = rgbHex(rampRgb(0.18, "tick"));
