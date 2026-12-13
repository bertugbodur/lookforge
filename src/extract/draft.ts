import { stringify } from "yaml";
import { z } from "zod";
import { measureExposure } from "../check/criteria.js";
import type { Pixels } from "../check/color.js";
import { extractJson } from "../generate/ai.js";
import type { ImageInput, Provider } from "../providers/types.js";
import {
  CAMERA_ANGLES,
  CAMERA_LOOKS,
  DEPTH_OF_FIELD,
  LIGHT_DIRECTIONS,
  LIGHT_HARDNESS,
  validateBrand,
  type PaletteColor,
} from "../schema/index.js";

/**
 * Turns references into a first brand.yaml. The palette always comes from the
 * pixels; a connected model may suggest the rest; everything it cannot fill
 * stays a clearly marked TODO. Pure, so the web app can reuse it.
 */

export type LightHardness = (typeof LIGHT_HARDNESS)[number];

/** Rough hardness from how wide the references' brightness spread is (p95 minus p5). */
export function estimateHardness(images: Pixels[]): LightHardness {
  if (images.length === 0) return "soft";
  const spread = images.reduce((sum, p) => sum + measureExposure(p).spread, 0) / images.length;
  return spread < 0.55 ? "soft" : spread < 0.66 ? "medium" : "hard";
}

const word = z.string().trim().min(1);
const list = z.array(word).catch([]);

/** What the model may suggest. Every part is optional and checked on its own. */
export const suggestionSchema = z.object({
  tagline: word.optional().catch(undefined),
  segment: word.optional().catch(undefined),
  lighting: z
    .object({
      direction: z.enum(LIGHT_DIRECTIONS),
      hardness: z.enum(LIGHT_HARDNESS),
      temperatureK: z.coerce.number().int(),
      shadows: word.optional().catch(undefined),
      goldenHourOnly: z.boolean().optional().catch(undefined),
    })
    .optional()
    .catch(undefined),
  camera: z
    .object({
      focalLengthMm: z.coerce.number(),
      aperture: z.coerce.number(),
      depthOfField: z.enum(DEPTH_OF_FIELD).optional().catch(undefined),
      angle: z.enum(CAMERA_ANGLES),
      look: z.enum(CAMERA_LOOKS),
    })
    .optional()
    .catch(undefined),
  composition: z
    .object({
      rules: list,
      negativeSpace: z.enum(["none", "some", "generous"]).optional().catch(undefined),
      productPlacement: word.optional().catch(undefined),
    })
    .optional()
    .catch(undefined),
  materials: z.array(z.object({ name: word, look: word })).optional().catch(undefined),
  backgrounds: list.optional(),
  mood: list.optional(),
  do: list.optional(),
  dont: list.optional(),
});

export type Suggestion = z.infer<typeof suggestionSchema>;

export function extractPrompt(palette: PaletteColor[], count: number): string {
  return [
    `These ${count} photos are a fashion brand's reference images. Suggest a brand guide from them.`,
    `The brand palette was already measured from the pixels: ${palette.map((c) => `${c.name} ${c.hex}`).join(", ")}. Do not change it.`,
    "Describe the look only: light, camera, composition, materials, places, mood and rules the photos follow. Do not describe or identify any person.",
    `Use only these values. lighting.direction: ${LIGHT_DIRECTIONS.join("|")}; lighting.hardness: ${LIGHT_HARDNESS.join("|")}; camera.angle: ${CAMERA_ANGLES.join("|")}; camera.look: ${CAMERA_LOOKS.join("|")}; camera.depthOfField: ${DEPTH_OF_FIELD.join("|")}.`,
    "lighting.temperatureK is a number from 1000 to 12000. `mood` is 3 to 6 single words. `backgrounds` are places or backdrops. `do` and `dont` are short rules the photos suggest. Leave out anything you cannot tell.",
    'Reply with JSON only, in this shape: {"tagline":"","segment":"","lighting":{"direction":"","hardness":"","temperatureK":0,"shadows":"","goldenHourOnly":false},"camera":{"focalLengthMm":0,"aperture":0,"depthOfField":"","angle":"","look":""},"composition":{"rules":[],"negativeSpace":"none|some|generous","productPlacement":""},"materials":[{"name":"","look":""}],"backgrounds":[],"mood":[],"do":[],"dont":[]}',
  ].join("\n");
}

/** Asks the connected model. Throws when it cannot read images or answers with no JSON. */
export async function suggestWithModel(
  provider: Provider,
  images: ImageInput[],
  palette: PaletteColor[],
): Promise<Suggestion> {
  if (!provider.analyzeImage) throw new Error(`${provider.label} cannot read images.`);
  const text = await provider.analyzeImage({
    system: "You are a creative director who writes brand guides from reference photos. You reply with JSON only.",
    prompt: extractPrompt(palette, images.length),
    images,
    temperature: 0.2,
    maxTokens: 2500,
    json: true,
  });
  return suggestionSchema.parse(extractJson(text));
}

export interface Draft {
  /** The brand as a plain object, key order as it is written. */
  brand: Record<string, unknown>;
  yaml: string;
  /** Fields still holding a TODO that the user must fill in. */
  todos: string[];
  /** Plain-language notes about what came from where. */
  notes: string[];
}

export interface DraftInput {
  name: string;
  palette: PaletteColor[];
  hardness: LightHardness;
  /** Reference image paths to keep in the file. */
  references?: string[];
  suggestion?: Suggestion;
}

const TODO = "TODO";

/**
 * Builds a brand file that always passes the schema. A suggestion part that
 * would break the schema or contradict itself is dropped and listed in `notes`.
 */
export function buildDraft(input: DraftInput): Draft {
  const palette: PaletteColor[] = [];
  for (const c of input.palette) if (!palette.some((p) => p.hex === c.hex)) palette.push(c);

  let brand: Record<string, unknown> = {
    name: input.name,
    tagline: `${TODO}: one line that sums the brand up`,
    segment: `${TODO}: for example luxury, premium, streetwear, accessories`,
    palette: { colors: palette, forbidden: [] },
    lighting: { direction: "front", hardness: input.hardness, temperatureK: 5200, goldenHourOnly: false },
    camera: { focalLengthMm: 50, aperture: 2.8, angle: "eye-level", look: "digital" },
    composition: { rules: [] },
    materials: [],
    backgrounds: [`${TODO}: where the shots happen`],
    mood: [TODO, TODO, TODO],
    do: [],
    dont: [],
    ...(input.references && input.references.length > 0 ? { references: input.references } : {}),
  };

  const notes: string[] = [
    "palette: measured from the pixels of your references.",
    `lighting.hardness: estimated from the contrast of your references (${input.hardness}).`,
  ];
  const s = input.suggestion;
  if (s) {
    const parts: [string, unknown][] = [
      ["tagline", s.tagline],
      ["segment", s.segment],
      ["lighting", s.lighting],
      ["camera", s.camera],
      ["composition", s.composition],
      ["materials", s.materials],
      ["backgrounds", s.backgrounds?.length ? s.backgrounds : undefined],
      ["mood", s.mood],
      ["do", s.do],
      ["dont", s.dont],
    ];
    for (const [key, value] of parts) {
      if (value === undefined) continue;
      const next = { ...brand, [key]: value };
      const check = validateBrand(next);
      if (check.ok && !check.conflicts.some((c) => c.severity === "error")) {
        brand = next;
        notes.push(`${key}: suggested by your model.`);
      } else {
        notes.push(`${key}: the model's suggestion did not fit the brand file format, so it was left out.`);
      }
    }
  }

  const todos = collectTodos(brand);
  const header = [
    "# Draft brand.yaml made by `lookforge extract`.",
    "# Palette comes from your reference images. Review every line before you rely on it.",
    ...(todos.length > 0 ? [`# Still to fill in: ${todos.join(", ")} (search for ${TODO}).`] : []),
    "",
  ].join("\n");
  return { brand, yaml: header + stringify(brand, { lineWidth: 0 }), todos, notes };
}

function collectTodos(brand: Record<string, unknown>): string[] {
  const found: string[] = [];
  for (const [key, value] of Object.entries(brand)) {
    const text = JSON.stringify(value);
    if (text.includes(`"${TODO}`)) found.push(key);
  }
  return found;
}
