import { z } from "zod";
import { extractJson } from "../generate/ai.js";
import type { ImageInput, Provider } from "../providers/types.js";
import type { Brand } from "../schema/index.js";

/**
 * The optional check by the user's own vision model. The image and the brand
 * rules go to the provider the user connected, nowhere else.
 */

export type RuleKind = "do" | "dont" | "composition" | "forbidden-color" | "avoid-pose";

export interface RuleStatement {
  kind: RuleKind;
  /** A sentence that is true when the image follows the rule. */
  statement: string;
}

export type RuleVerdict = "pass" | "fail" | "unclear";

export interface RuleResult extends RuleStatement {
  verdict: RuleVerdict;
  reason: string;
}

export interface VisionResult {
  light: { score: number; reason: string };
  rules: RuleResult[];
  summary: string;
}

const MAX_RULES = 30;

/** Every brand rule a picture can be held against, each worded so "pass" means the image obeys it. */
export function visionRules(brand: Brand): RuleStatement[] {
  const rules: RuleStatement[] = [
    ...brand.do.map((t) => ({ kind: "do" as const, statement: t })),
    ...brand.dont.map((t) => ({ kind: "dont" as const, statement: `Avoids this: ${t}` })),
    ...brand.composition.rules.map((t) => ({ kind: "composition" as const, statement: t })),
    ...brand.palette.forbidden.map((f) => ({
      kind: "forbidden-color" as const,
      statement: `Contains no ${f.name}${f.hex ? ` (${f.hex})` : ""}`,
    })),
    ...(brand.poses?.avoid ?? []).map((t) => ({ kind: "avoid-pose" as const, statement: `Does not show this pose: ${t}` })),
  ];
  return rules.slice(0, MAX_RULES);
}

function describeBrand(brand: Brand): string {
  const l = brand.lighting;
  return JSON.stringify({
    brand: brand.name,
    segment: brand.segment,
    mood: brand.mood,
    lighting: {
      direction: l.direction,
      hardness: l.hardness,
      temperatureK: l.temperatureK,
      ...(l.shadows ? { shadows: l.shadows } : {}),
      goldenHourOnly: l.goldenHourOnly,
    },
    camera: { look: brand.camera.look, angle: brand.camera.angle },
  });
}

const reply = z.object({
  light: z.object({
    score: z.coerce.number().transform((n) => Math.round(Math.max(0, Math.min(100, n)))),
    reason: z.string().trim().catch(""),
  }),
  rules: z
    .array(
      z.object({
        i: z.coerce.number().int(),
        verdict: z.enum(["pass", "fail", "unclear"]).catch("unclear"),
        reason: z.string().trim().catch(""),
      }),
    )
    .catch([]),
  summary: z.string().trim().catch(""),
});

export function visionPrompt(brand: Brand, rules: RuleStatement[]): string {
  return [
    "Check the attached photo against this brand guide.",
    `Brand guide (JSON): ${describeBrand(brand)}`,
    "1. Score the lighting from 0 to 100: its direction, hardness, color temperature and shadows, and the overall mood, against the guide. 100 means it matches exactly.",
    rules.length > 0
      ? `2. For each numbered statement say "pass" if it is true of the photo, "fail" if it is not, "unclear" if you cannot tell:\n${rules.map((r, i) => `${i + 1}. ${r.statement}`).join("\n")}`
      : "2. There are no numbered statements.",
    "Keep every reason under 25 words and name what you see. Do not describe people beyond what the statements need.",
    'Reply with JSON only, in this shape: {"light":{"score":0,"reason":""},"rules":[{"i":1,"verdict":"pass","reason":""}],"summary":"one sentence"}',
  ].join("\n");
}

/** Asks the connected model. Throws when the reply is not usable; the caller reports it. */
export async function visionCheck(provider: Provider, brand: Brand, image: ImageInput): Promise<VisionResult> {
  if (!provider.analyzeImage) throw new Error(`${provider.label} cannot read images.`);
  const rules = visionRules(brand);
  const text = await provider.analyzeImage({
    system: "You are a fair but exacting art director who checks fashion photos against a brand guide. You reply with JSON only.",
    prompt: visionPrompt(brand, rules),
    images: [image],
    temperature: 0.2,
    maxTokens: 1500,
    json: true,
  });
  const parsed = reply.parse(extractJson(text));
  const byIndex = new Map(parsed.rules.map((r) => [r.i, r]));
  return {
    light: parsed.light,
    rules: rules.map((r, i) => {
      const found = byIndex.get(i + 1);
      return { ...r, verdict: found?.verdict ?? "unclear", reason: found?.reason ?? "" };
    }),
    summary: parsed.summary,
  };
}
