/**
 * Document colours: hex codes only (#RRGGBB), the grey defaults every
 * template starts with, and a toned-down palette read from a logo.
 */

/** Quiet greys: professional on every template until a business changes them. */
export const DEFAULT_COLOURS = { primary: "#2E3A46", secondary: "#6B7785" };

export const isHex = (value: string) => /^#[0-9a-f]{6}$/i.test(value);

/** What the hex box shows while typing: one leading #, then up to 6 hex digits. */
export function hexText(raw: string): string {
  const digits = raw.replace(/[^0-9a-f]/gi, "").slice(0, 6);
  return raw.trim() || digits ? `#${digits.toUpperCase()}` : "";
}

/** "#abc" / "abc" / "#AABBCC" / "aabbcc" → "#AABBCC"; null if not a colour. */
export function toHex(text: string): string | null {
  const m = /^#*([0-9a-f]{6}|[0-9a-f]{3})$/i.exec(text.trim());
  if (!m) return null;
  const digits =
    m[1].length === 3 ? [...m[1]].map((c) => c + c).join("") : m[1];
  return `#${digits.toUpperCase()}`;
}

/** The first colour code in pasted text ("color: #1a2b3c;", "##1A2B3C", "1a2b3c"). */
export function hexFromPaste(text: string): string | null {
  const m = /(?<![0-9a-f])#*([0-9a-f]{6}|[0-9a-f]{3})(?![0-9a-f])/i.exec(text);
  return m ? toHex(m[1]) : null;
}

type Rgb = [number, number, number];

export function hexToRgb(hex: string): Rgb {
  const n = parseInt(hex.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}
export function rgbToHex([r, g, b]: Rgb): string {
  return `#${[r, g, b]
    .map((v) =>
      Math.round(Math.min(255, Math.max(0, v)))
        .toString(16)
        .padStart(2, "0"),
    )
    .join("")
    .toUpperCase()}`;
}

/** Hue 0–360, saturation and value 0–1 (the picker's square and slider). */
export function rgbToHsv([r, g, b]: Rgb): [number, number, number] {
  const [rr, gg, bb] = [r / 255, g / 255, b / 255];
  const max = Math.max(rr, gg, bb);
  const d = max - Math.min(rr, gg, bb);
  return [hueOf(rr, gg, bb, max, d), max ? d / max : 0, max];
}
export function hsvToRgb(h: number, s: number, v: number): Rgb {
  const f = (n: number) => {
    const k = (n + h / 60) % 6;
    return 255 * (v - v * s * Math.max(0, Math.min(k, 4 - k, 1)));
  };
  return [f(5), f(3), f(1)];
}

function hueOf(r: number, g: number, b: number, max: number, d: number) {
  if (!d) return 0;
  const h =
    max === r
      ? ((g - b) / d) % 6
      : max === g
        ? (b - r) / d + 2
        : (r - g) / d + 4;
  return (h * 60 + 360) % 360;
}
function rgbToHsl([r, g, b]: Rgb): [number, number, number] {
  const [rr, gg, bb] = [r / 255, g / 255, b / 255];
  const max = Math.max(rr, gg, bb);
  const min = Math.min(rr, gg, bb);
  const d = max - min;
  const l = (max + min) / 2;
  const s = d ? d / (1 - Math.abs(2 * l - 1)) : 0;
  return [hueOf(rr, gg, bb, max, d), s, l];
}
function hslToRgb(h: number, s: number, l: number): Rgb {
  const a = s * Math.min(l, 1 - l);
  const f = (n: number) => {
    const k = (n + h / 30) % 12;
    return 255 * (l - a * Math.max(-1, Math.min(k - 3, 9 - k, 1)));
  };
  return [f(0), f(8), f(4)];
}

/** WCAG contrast of a colour against white text. */
function contrastWithWhite(rgb: Rgb): number {
  const [r, g, b] = rgb.map((v) => {
    const c = v / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 1.05 / (0.2126 * r + 0.7152 * g + 0.0722 * b + 0.05);
}

/**
 * A calmer version of a logo colour: saturation capped, lightness set, then
 * darkened until white text on it reads well (both are used behind white
 * text: the table header and total, and Modern's contact bar).
 */
function soften(
  h: number,
  s: number,
  cap: number,
  l: number,
  contrast: number,
) {
  const sat = Math.min(s, cap);
  let light = l;
  let rgb = hslToRgb(h, sat, light);
  while (contrastWithWhite(rgb) < contrast && light > 0.12) {
    light -= 0.02;
    rgb = hslToRgb(h, sat, light);
  }
  return rgbToHex(rgb);
}

const BINS = 36; // 10° of hue each
const distance = (a: number, b: number) => {
  const d = Math.abs(a - b) % 360;
  return Math.min(d, 360 - d);
};

/**
 * The main colours of a logo (RGBA pixels, e.g. from a canvas), toned down
 * for documents: the most used colourful hue becomes the primary colour, and
 * a clearly different second hue (or a lighter, softer primary) the
 * secondary. White, black, greys and transparent pixels are ignored; null
 * when the logo has no colour at all.
 */
export function logoPalette(
  pixels: ArrayLike<number>,
): { primary: string; secondary: string } | null {
  const weight = new Array<number>(BINS).fill(0);
  const sums = Array.from({ length: BINS }, () => ({ x: 0, y: 0, s: 0 }));
  for (let i = 0; i + 3 < pixels.length; i += 4) {
    if (pixels[i + 3] < 200) continue;
    const [h, s, l] = rgbToHsl([pixels[i], pixels[i + 1], pixels[i + 2]]);
    if (s < 0.2 || l < 0.1 || l > 0.92) continue;
    const w = s * (1 - Math.abs(2 * l - 1)); // vivid, mid-tone pixels count most
    const bin = Math.floor(h / (360 / BINS)) % BINS;
    weight[bin] += w;
    const rad = (h * Math.PI) / 180;
    sums[bin].x += Math.cos(rad) * w;
    sums[bin].y += Math.sin(rad) * w;
    sums[bin].s += s * w;
  }
  // Each hue with its neighbours, so a colour split across two bins still wins.
  const near = (i: number) => [(i + BINS - 1) % BINS, i, (i + 1) % BINS];
  const score = weight.map((_, i) =>
    near(i).reduce((t, j) => t + weight[j], 0),
  );
  const total = weight.reduce((t, w) => t + w, 0);
  if (total < 1) return null;
  const colourAt = (i: number) => {
    let x = 0;
    let y = 0;
    let s = 0;
    let w = 0;
    for (const j of near(i)) {
      x += sums[j].x;
      y += sums[j].y;
      s += sums[j].s;
      w += weight[j];
    }
    return {
      h: ((Math.atan2(y, x) * 180) / Math.PI + 360) % 360,
      s: w ? s / w : 0,
    };
  };
  const top = score.indexOf(Math.max(...score));
  const main = colourAt(top);
  let second: { h: number; s: number } | null = null;
  let best = 0;
  score.forEach((value, i) => {
    const c = colourAt(i);
    if (
      distance(c.h, main.h) >= 40 &&
      value >= score[top] * 0.2 &&
      value > best
    ) {
      best = value;
      second = c;
    }
  });
  const other = second as { h: number; s: number } | null;
  return {
    primary: soften(main.h, main.s, 0.5, 0.4, 4.5),
    secondary: other
      ? soften(other.h, other.s, 0.45, 0.42, 4.5)
      : soften(main.h, main.s, 0.3, 0.55, 3),
  };
}
