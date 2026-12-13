import { hasPerson } from "../generate/shots.js";
import { buildNegatives, describeStyle, type StyleFacts } from "../generate/style.js";
import type { AdapterInput } from "../generate/types.js";
import type { Framing } from "../presets/channels.js";

/** Everything an adapter needs, resolved once. */
export interface Resolved {
  input: AdapterInput;
  style: StyleFacts;
  withPerson: boolean;
  avoid: string[];
  notes: string[];
}

export function resolve(input: AdapterInput): Resolved {
  const withPerson = hasPerson(input.brand, input.variant);
  const style = describeStyle(input.brand, input.variant, input.shot, withPerson);
  const negatives = buildNegatives(input.brand, style.plainBackground);
  return { input, style, withPerson, avoid: negatives.items, notes: [...negatives.notes] };
}

const FRAMING: Record<Framing, string> = {
  wide: "wide shot",
  full: "full-length shot",
  medium: "medium shot",
  close: "close-up",
  detail: "detail close-up",
  flat: "flat lay shot from directly above",
};

export const framingPhrase = (f: Framing): string => FRAMING[f];

/** The kind of photograph, used to open prompts. */
export function imageType(r: Resolved): string {
  if (r.style.plainBackground) return "E-commerce product photograph";
  return r.withPerson ? "Editorial fashion photograph" : "Editorial product photograph";
}

export function sentence(s: string): string {
  const t = s.trim().replace(/[.\s]+$/, "");
  return t ? `${t.charAt(0).toUpperCase()}${t.slice(1)}.` : "";
}

/** Palette as "Rust #B5541C (about 40%), ...". */
export function paletteWithHex(style: StyleFacts): string {
  return style.palette.map((c) => `${c.name} ${c.hex} (about ${c.usage}%)`).join(", ");
}

export function paletteNames(style: StyleFacts): string {
  return style.palette.map((c) => c.name.toLowerCase()).join(", ");
}

export function materialsPhrase(style: StyleFacts, max = 3): string {
  return style.materials
    .slice(0, max)
    .map((m) => `${m.name} (${m.look})`)
    .join("; ");
}

export function posesPhrase(style: StyleFacts): string | undefined {
  if (!style.poses) return undefined;
  const parts: string[] = [];
  if (style.poses.allowed.length) parts.push(`ideas: ${style.poses.allowed.join(", ")}`);
  if (style.poses.avoid.length) parts.push(`never: ${style.poses.avoid.join(", ")}`);
  return parts.length ? parts.join("; ") : undefined;
}

/**
 * Natural-language body shared by Flux, Gemini and GPT Image: one sentence per
 * topic, most important first.
 */
export function naturalBody(r: Resolved, options: { hex: boolean }): string[] {
  const { input, style } = r;
  const lines: string[] = [];
  lines.push(
    sentence(`${imageType(r)}, ${framingPhrase(input.shot.framing)}: ${input.shot.scene}`),
  );
  lines.push(sentence(`Setting: ${style.setting}`));
  lines.push(sentence(`Lighting: ${style.lighting}`));
  lines.push(sentence(`Camera: ${style.camera}`));
  lines.push(
    sentence(`Color palette: ${options.hex ? paletteWithHex(style) : paletteNames(style)}`),
  );
  if (style.materials.length) lines.push(sentence(`Materials: ${materialsPhrase(style)}`));
  if (style.casting) lines.push(sentence(`The model: ${style.casting}`));
  const poses = posesPhrase(style);
  if (poses) lines.push(sentence(`Posing: ${poses}`));
  if (style.composition.length) lines.push(sentence(`Composition: ${style.composition.join("; ")}`));
  if (style.copySpace) lines.push(sentence(`Keep space for text: ${style.copySpace}`));
  lines.push(sentence(`Mood: ${style.mood.join(", ")}`));
  return lines.filter(Boolean);
}

export function avoidSentence(avoid: string[]): string | undefined {
  return avoid.length ? sentence(`Keep these out of the image: ${avoid.join(", ")}`) : undefined;
}
