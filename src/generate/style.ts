import type { Brand, PaletteColor } from "../schema/index.js";
import type { ChannelVariant } from "../presets/channels.js";
import type { Shot } from "./types.js";

/**
 * The brand, reduced to plain-English facts that every adapter can phrase in
 * its own way. Pure; no model-specific syntax lives here.
 */
export interface StyleFacts {
  /** For example "hard low-side light, 3200K, long, defined shadows, golden hour only". */
  lighting: string;
  /** For example "35mm lens, f/2.8, low angle, shallow depth of field, film look with visible grain". */
  camera: string;
  /** Palette sorted by usage, largest first. */
  palette: PaletteColor[];
  materials: { name: string; look: string }[];
  mood: string[];
  composition: string[];
  /** Model direction, present only when the shot has a person in it. */
  casting?: string;
  poses?: { allowed: string[]; avoid: string[] };
  /** Where the shot happens. */
  setting: string;
  /** True when the setting is a plain backdrop (packshots). */
  plainBackground: boolean;
  /** Space to keep empty for text, when the channel needs it. */
  copySpace?: string;
  dos: string[];
}

const DIRECTION: Record<Brand["lighting"]["direction"], string> = {
  front: "front light",
  side: "side light",
  "low-side": "low side light",
  top: "overhead light",
  back: "backlight",
};

const HARDNESS: Record<Brand["lighting"]["hardness"], string> = {
  soft: "soft",
  medium: "controlled",
  hard: "hard",
};

const ANGLE: Record<Brand["camera"]["angle"], string> = {
  "eye-level": "eye-level angle",
  low: "low angle",
  high: "high angle",
  overhead: "overhead view",
};

export function describeLighting(brand: Brand): string {
  const l = brand.lighting;
  const parts = [`${HARDNESS[l.hardness]} ${DIRECTION[l.direction]}`, `${l.temperatureK}K`];
  if (l.shadows) parts.push(`${l.shadows} shadows`);
  if (l.goldenHourOnly) parts.push("golden hour only");
  return parts.join(", ");
}

export function describeCamera(brand: Brand): string {
  const c = brand.camera;
  const parts = [`${c.focalLengthMm}mm lens`, `f/${c.aperture}`, ANGLE[c.angle]];
  if (c.depthOfField) parts.push(`${c.depthOfField} depth of field`);
  parts.push(c.look === "film" ? "film look with visible grain" : "clean digital capture");
  return parts.join(", ");
}

/** Relative luminance, 0 (black) to 1 (white). */
function luminance(hex: string): number {
  const channel = (i: number) => {
    const v = parseInt(hex.slice(1 + i * 2, 3 + i * 2), 16) / 255;
    return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * channel(0) + 0.7152 * channel(1) + 0.0722 * channel(2);
}

function lightestColor(brand: Brand): PaletteColor {
  const colors = brand.palette.colors;
  return colors.reduce((a, b) => (luminance(b.hex) > luminance(a.hex) ? b : a));
}

export function describeStyle(
  brand: Brand,
  variant: ChannelVariant,
  shot: Shot,
  withPerson: boolean,
): StyleFacts {
  const plain = variant.plainBackground === true;
  const backgrounds = brand.backgrounds;
  const setting = plain
    ? `a plain seamless backdrop in ${lightestColor(brand).name.toLowerCase()}`
    : (shot.setting ?? backgrounds[(shot.index - 1) % backgrounds.length] ?? backgrounds[0] ?? "");

  const composition = [...brand.composition.rules];
  if (brand.composition.productPlacement) {
    composition.push(`product placement: ${brand.composition.productPlacement}`);
  }
  if (brand.composition.negativeSpace && brand.composition.negativeSpace !== "none") {
    composition.push(`${brand.composition.negativeSpace} negative space`);
  }

  const casting = brand.casting;
  const castingParts: string[] = [];
  if (withPerson && casting) {
    if (casting.ageRange) castingParts.push(`aged ${casting.ageRange.min} to ${casting.ageRange.max}`);
    if (casting.expression) castingParts.push(`${casting.expression} expression`);
    if (casting.posture) castingParts.push(`${casting.posture} posture`);
    if (casting.hairMakeup) castingParts.push(casting.hairMakeup);
  }

  return {
    lighting: describeLighting(brand),
    camera: describeCamera(brand),
    palette: [...brand.palette.colors].sort((a, b) => b.usage - a.usage),
    materials: brand.materials,
    mood: brand.mood,
    composition,
    ...(castingParts.length > 0 ? { casting: castingParts.join(", ") } : {}),
    ...(withPerson && brand.poses ? { poses: brand.poses } : {}),
    setting,
    plainBackground: plain,
    ...(variant.copySpace ? { copySpace: variant.copySpace } : {}),
    dos: brand.do,
  };
}

export interface Negatives {
  items: string[];
  notes: string[];
}

/** Words that mean "studio-like backdrop"; they contradict a plain-backdrop packshot. */
const BACKDROP_WORDS = /\b(studio|sweep|backdrop|background|seamless)\b/i;

/**
 * Builds the avoid-list: forbidden color names first, then the brand's dont rules.
 * For plain-backdrop variants, rules that forbid studio-like backdrops are dropped
 * (they would contradict the packshot itself) and the user is told.
 */
export function buildNegatives(brand: Brand, plainBackground: boolean): Negatives {
  const notes: string[] = [];
  const seen = new Set<string>();
  const items: string[] = [];

  const add = (value: string) => {
    const key = value.trim().toLowerCase();
    if (!key || seen.has(key)) return;
    seen.add(key);
    items.push(value.trim());
  };

  brand.palette.forbidden.forEach((f) => add(f.name));
  for (const rule of brand.dont) {
    if (plainBackground && BACKDROP_WORDS.test(rule)) {
      notes.push(`Left out "${rule}" from the avoid list: this variant needs a plain backdrop.`);
      continue;
    }
    add(rule);
  }
  return { items, notes };
}
