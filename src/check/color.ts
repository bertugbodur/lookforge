/**
 * Color math shared by the CLI (pixels from sharp) and the web app (pixels from
 * a Canvas). Pure: no Node APIs, only numbers in and numbers out, so both sides
 * give the same result for the same pixels.
 */

export type Rgb = [number, number, number];
export type Lab = [number, number, number];

/** RGBA pixels, four bytes each, row by row (what sharp `raw` and Canvas `getImageData` both give). */
export interface Pixels {
  data: ArrayLike<number>;
  width: number;
  height: number;
}

export function hexToRgb(hex: string): Rgb {
  const v = hex.replace("#", "");
  const full = v.length === 3 ? [...v].map((c) => c + c).join("") : v;
  const n = Number.parseInt(full, 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

export function rgbToHex([r, g, b]: Rgb): string {
  const part = (x: number) => Math.max(0, Math.min(255, Math.round(x))).toString(16).padStart(2, "0");
  return `#${part(r)}${part(g)}${part(b)}`.toUpperCase();
}

const toLinear = (c: number) => {
  const s = c / 255;
  return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
};

/** sRGB to CIE L*a*b* (D65 white). */
export function rgbToLab([r, g, b]: Rgb): Lab {
  const lr = toLinear(r);
  const lg = toLinear(g);
  const lb = toLinear(b);
  const x = (0.4124564 * lr + 0.3575761 * lg + 0.1804375 * lb) / 0.95047;
  const y = 0.2126729 * lr + 0.7151522 * lg + 0.072175 * lb;
  const z = (0.0193339 * lr + 0.119192 * lg + 0.9503041 * lb) / 1.08883;
  const f = (t: number) => (t > 216 / 24389 ? Math.cbrt(t) : ((24389 / 27) * t + 16) / 116);
  const fx = f(x);
  const fy = f(y);
  const fz = f(z);
  return [116 * fy - 16, 500 * (fx - fy), 200 * (fy - fz)];
}

export const hexToLab = (hex: string): Lab => rgbToLab(hexToRgb(hex));

const RAD = Math.PI / 180;
const hueOf = (b: number, a: number) => {
  if (a === 0 && b === 0) return 0;
  const h = Math.atan2(b, a) / RAD;
  return h < 0 ? h + 360 : h;
};

/** CIEDE2000 color difference. About 1 is barely visible, 2 to 10 is noticeable at a glance. */
export function deltaE(lab1: Lab, lab2: Lab): number {
  const [L1, a1, b1] = lab1;
  const [L2, a2, b2] = lab2;
  const C1 = Math.hypot(a1, b1);
  const C2 = Math.hypot(a2, b2);
  const Cbar7 = ((C1 + C2) / 2) ** 7;
  const G = 0.5 * (1 - Math.sqrt(Cbar7 / (Cbar7 + 25 ** 7)));
  const a1p = (1 + G) * a1;
  const a2p = (1 + G) * a2;
  const C1p = Math.hypot(a1p, b1);
  const C2p = Math.hypot(a2p, b2);
  const h1p = hueOf(b1, a1p);
  const h2p = hueOf(b2, a2p);

  const dLp = L2 - L1;
  const dCp = C2p - C1p;
  let dhp = 0;
  if (C1p * C2p !== 0) {
    dhp = h2p - h1p;
    if (dhp > 180) dhp -= 360;
    else if (dhp < -180) dhp += 360;
  }
  const dHp = 2 * Math.sqrt(C1p * C2p) * Math.sin((dhp * RAD) / 2);

  const Lbp = (L1 + L2) / 2;
  const Cbp = (C1p + C2p) / 2;
  let hbp: number;
  if (C1p * C2p === 0) hbp = h1p + h2p;
  else if (Math.abs(h1p - h2p) <= 180) hbp = (h1p + h2p) / 2;
  else hbp = h1p + h2p < 360 ? (h1p + h2p + 360) / 2 : (h1p + h2p - 360) / 2;

  const T =
    1 -
    0.17 * Math.cos((hbp - 30) * RAD) +
    0.24 * Math.cos(2 * hbp * RAD) +
    0.32 * Math.cos((3 * hbp + 6) * RAD) -
    0.2 * Math.cos((4 * hbp - 63) * RAD);
  const dTheta = 30 * Math.exp(-(((hbp - 275) / 25) ** 2));
  const Cbp7 = Cbp ** 7;
  const Rc = 2 * Math.sqrt(Cbp7 / (Cbp7 + 25 ** 7));
  const Sl = 1 + (0.015 * (Lbp - 50) ** 2) / Math.sqrt(20 + (Lbp - 50) ** 2);
  const Sc = 1 + 0.045 * Cbp;
  const Sh = 1 + 0.015 * Cbp * T;
  const Rt = -Math.sin(2 * dTheta * RAD) * Rc;

  const l = dLp / Sl;
  const c = dCp / Sc;
  const h = dHp / Sh;
  return Math.sqrt(l * l + c * c + h * h + Rt * c * h);
}

/** Visits a fixed grid of at most about `maxSamples` opaque pixels, the same ones on every platform. */
export function samplePixels(
  pixels: Pixels,
  visit: (r: number, g: number, b: number) => void,
  maxSamples = 65536,
): number {
  const { data, width, height } = pixels;
  const step = Math.max(1, Math.floor(Math.sqrt((width * height) / maxSamples)));
  let seen = 0;
  for (let y = 0; y < height; y += step) {
    for (let x = 0; x < width; x += step) {
      const i = (y * width + x) * 4;
      if ((data[i + 3] ?? 255) < 128) continue;
      visit(data[i] ?? 0, data[i + 1] ?? 0, data[i + 2] ?? 0);
      seen++;
    }
  }
  return seen;
}

export interface Coverage {
  /** Share of the sampled pixels that look like the target, 0 to 1. */
  share: number;
  /** Average color of those pixels, when there are any. */
  mean?: string;
}

/**
 * How much of the picture looks like each target color. A pixel counts for a target
 * when it is within `threshold` delta E (CIEDE2000) of it and no closer to any of the
 * `keep` colors (the brand's own palette), so a brand color is never read as forbidden.
 * Pixels are grouped into 4096 buckets first, so this stays fast on large images.
 */
export function colorCoverage(pixels: Pixels, targets: Lab[], threshold: number, keep: Lab[] = []): Coverage[] {
  const bins = new Map<number, { n: number; r: number; g: number; b: number }>();
  const total = samplePixels(pixels, (r, g, b) => {
    const key = ((r >> 4) << 8) | ((g >> 4) << 4) | (b >> 4);
    const bin = bins.get(key);
    if (bin) {
      bin.n++;
      bin.r += r;
      bin.g += g;
      bin.b += b;
    } else bins.set(key, { n: 1, r, g, b });
  });
  const sums = targets.map(() => ({ n: 0, r: 0, g: 0, b: 0 }));
  if (total > 0) {
    for (const bin of bins.values()) {
      const lab = rgbToLab([bin.r / bin.n, bin.g / bin.n, bin.b / bin.n]);
      const nearestKept = keep.reduce((best, k) => Math.min(best, deltaE(lab, k)), Number.POSITIVE_INFINITY);
      targets.forEach((t, i) => {
        const d = deltaE(lab, t);
        if (d >= threshold || d >= nearestKept) return;
        const s = sums[i]!;
        s.n += bin.n;
        s.r += bin.r;
        s.g += bin.g;
        s.b += bin.b;
      });
    }
  }
  return sums.map((s) => ({
    share: total === 0 ? 0 : s.n / total,
    ...(s.n > 0 ? { mean: rgbToHex([s.r / s.n, s.g / s.n, s.b / s.n]) } : {}),
  }));
}

export interface DominantColor {
  hex: string;
  /** Share of the sampled pixels, 0 to 1. */
  share: number;
}

/**
 * The main colors of an image, biggest first. Pixels are grouped into 4096
 * buckets, then buckets closer than `mergeBelow` (delta E) are merged.
 */
export function dominantColors(pixels: Pixels, count = 5, mergeBelow = 10): DominantColor[] {
  const bins = new Map<number, { n: number; r: number; g: number; b: number }>();
  const total = samplePixels(pixels, (r, g, b) => {
    const key = ((r >> 4) << 8) | ((g >> 4) << 4) | (b >> 4);
    const bin = bins.get(key);
    if (bin) {
      bin.n++;
      bin.r += r;
      bin.g += g;
      bin.b += b;
    } else bins.set(key, { n: 1, r, g, b });
  });
  if (total === 0) return [];

  const ordered = [...bins.entries()].sort((a, b) => b[1].n - a[1].n || a[0] - b[0]);
  const clusters: { n: number; r: number; g: number; b: number; lab: Lab }[] = [];
  for (const [, bin] of ordered) {
    const lab = rgbToLab([bin.r / bin.n, bin.g / bin.n, bin.b / bin.n]);
    const home = clusters.find((c) => deltaE(c.lab, lab) < mergeBelow);
    if (home) {
      home.n += bin.n;
      home.r += bin.r;
      home.g += bin.g;
      home.b += bin.b;
      home.lab = rgbToLab([home.r / home.n, home.g / home.n, home.b / home.n]);
    } else clusters.push({ n: bin.n, r: bin.r, g: bin.g, b: bin.b, lab });
  }

  return clusters
    .sort((a, b) => b.n - a.n)
    .map((c) => ({ hex: rgbToHex([c.r / c.n, c.g / c.n, c.b / c.n]), share: c.n / total }))
    .filter((c) => c.share >= 0.01)
    .slice(0, count);
}
