// Adapted from eidolon-sc/frontend/src/lib/imageColor.ts to preserve 283 idol impression colors.

export const paperColors = {
  body: { light: "#fbfcfe", dark: "#14171d" },
  ink: { light: "#1c2a4a", dark: "#e3e9f5" },
} as const;

export const mutedColors = { light: "#f2f4f7", dark: "#242934" } as const;

export type ModePair = { light: string; dark: string };

export type ImageColorScale = {
  raw: string;
  mark: ModePair;
  wall: ModePair;
  button: { bg: ModePair; fg: ModePair };
  accent: ModePair;
  onAccent: ModePair;
  call: { deep: string };
};

type Oklch = { l: number; c: number; h: number };

const AA = 4.5;
const GRAPHIC = 3;
const scales = new Map<string, ImageColorScale>();

export function imageColorScale(hex: string): ImageColorScale {
  const raw = normalizeHex(hex);
  let scale = scales.get(raw);
  if (!scale) scales.set(raw, (scale = deriveScale(raw)));
  return scale;
}

function deriveScale(raw: string): ImageColorScale {
  const base = toOklch(raw);
  const at = (l: number, c: number) => fromOklch({ l, c: Math.min(c, base.c), h: base.h });
  const { body } = paperColors;

  const wall = { light: at(0.955, 0.018), dark: at(0.2, 0.016) };
  const callDeep = at(0.26, base.c * 0.45);
  const mark = {
    light: contrast(raw, mutedColors.light) >= GRAPHIC ? raw : readableOn(base, mutedColors.light, GRAPHIC, 0.16),
    dark: contrast(raw, mutedColors.dark) >= GRAPHIC ? raw : readableOn(base, mutedColors.dark, GRAPHIC, 0.14),
  };
  const buttonBg = { light: raw, dark: mark.dark };
  const accent = { light: readableOn(base, body.light, AA, 0.16), dark: readableOn(base, body.dark, AA, 0.14) };
  const buttonFg = { light: readableOn(base, buttonBg.light, AA, 0.14), dark: readableOn(base, buttonBg.dark, AA, 0.14) };
  return {
    raw,
    mark,
    wall,
    button: { bg: buttonBg, fg: buttonFg },
    accent,
    onAccent: { light: mostReadable(accent.light), dark: mostReadable(accent.dark) },
    call: { deep: callDeep },
  };
}

export function contrast(a: string, b: string): number {
  const [la, lb] = [luminance(a), luminance(b)];
  return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
}

function mostReadable(bg: string): string {
  const candidates = [paperColors.body.light, paperColors.ink.light, paperColors.body.dark, paperColors.ink.dark];
  return candidates.reduce((best, c) => (contrast(c, bg) > contrast(best, bg) ? c : best));
}

function readableOn(base: Oklch, against: string, ratio: number, maxC: number): string {
  return luminance(against) > 0.18
    ? darkenUntil(base, against, ratio, maxC)
    : lightenUntil(base, against, ratio, maxC);
}

function darkenUntil(base: Oklch, against: string, ratio: number, maxC: number): string {
  for (let l = Math.min(base.l, 0.7); l > 0.05; l -= 0.01) {
    const hex = fromOklch({ l, c: Math.min(base.c, maxC), h: base.h });
    if (contrast(hex, against) >= ratio) return hex;
  }
  return "#000000";
}

function lightenUntil(base: Oklch, against: string, ratio: number, maxC: number): string {
  for (let l = Math.max(base.l, 0.5); l < 1; l += 0.01) {
    const hex = fromOklch({ l, c: Math.min(base.c, maxC), h: base.h });
    if (contrast(hex, against) >= ratio) return hex;
  }
  return "#ffffff";
}

function normalizeHex(hex: string): string {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex.trim());
  if (!m) return "#1c2a4a";
  return `#${m[1].toLowerCase()}`;
}

function toRgb(hex: string): [number, number, number] {
  const n = parseInt(normalizeHex(hex).slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((v) => v / 255) as [number, number, number];
}

const toLinear = (v: number) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
const fromLinear = (v: number) => (v <= 0.0031308 ? 12.92 * v : 1.055 * v ** (1 / 2.4) - 0.055);

function luminance(hex: string): number {
  const [r, g, b] = toRgb(hex).map(toLinear);
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function toOklch(hex: string): Oklch {
  const [r, g, b] = toRgb(hex).map(toLinear);
  const l_ = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m_ = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s_ = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  const L = 0.2104542553 * l_ + 0.793617785 * m_ - 0.0040720468 * s_;
  const A = 1.9779984951 * l_ - 2.428592205 * m_ + 0.4505937099 * s_;
  const B = 0.0259040371 * l_ + 0.7827717662 * m_ - 0.808675766 * s_;
  return { l: L, c: Math.hypot(A, B), h: Math.atan2(B, A) };
}

function fromOklch({ l, c, h }: Oklch): string {
  for (let chroma = c; chroma >= 0; chroma -= 0.002) {
    const rgb = oklabToRgb(l, chroma * Math.cos(h), chroma * Math.sin(h));
    if (rgb.every((v) => v >= -1e-4 && v <= 1 + 1e-4)) return toHex(rgb);
  }
  return toHex(oklabToRgb(l, 0, 0));
}

function oklabToRgb(L: number, A: number, B: number): number[] {
  const l = (L + 0.3963377774 * A + 0.2158037573 * B) ** 3;
  const m = (L - 0.1055613458 * A - 0.0638541728 * B) ** 3;
  const s = (L - 0.0894841775 * A - 1.291485548 * B) ** 3;
  return [
    4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
    -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
    -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s,
  ].map(fromLinear);
}

function toHex(rgb: number[]): string {
  return `#${rgb
    .map((v) => Math.round(Math.min(1, Math.max(0, v)) * 255).toString(16).padStart(2, "0"))
    .join("")}`;
}
