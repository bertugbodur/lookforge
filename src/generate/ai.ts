import { z } from "zod";
import type { ChannelVariant } from "../presets/channels.js";
import type { Provider } from "../providers/types.js";
import { TEMPERATURE, type Creativity } from "../providers/types.js";
import type { Brand } from "../schema/index.js";
import { hasPerson, type ShotPlan } from "./shots.js";
import type { Shot, ShotBrief } from "./types.js";

const FRAMINGS = ["wide", "full", "medium", "close", "detail", "flat"] as const;

const planSchema = z.object({
  shots: z
    .array(
      z.object({
        title: z.string().trim().min(1),
        framing: z.enum(FRAMINGS).catch("medium"),
        scene: z.string().trim().min(1),
        setting: z.string().trim().min(1).optional().catch(undefined),
      }),
    )
    .min(1),
});

/** Pulls the first JSON object out of a model reply, tolerating code fences and chatter. */
export function extractJson(text: string): unknown {
  const fenced = /```(?:json)?\s*([\s\S]*?)```/i.exec(text);
  const candidate = fenced?.[1] ?? text;
  const start = candidate.indexOf("{");
  const end = candidate.lastIndexOf("}");
  if (start === -1 || end <= start) throw new Error("the reply contained no JSON object");
  return JSON.parse(candidate.slice(start, end + 1));
}

function planningPrompt(brand: Brand, variant: ChannelVariant, brief: ShotBrief, frames: number): string {
  const person = hasPerson(brand, variant);
  const facts = {
    brand: brand.name,
    segment: brand.segment,
    mood: brand.mood,
    locations: brand.backgrounds,
    composition: brand.composition.rules,
    ...(brand.poses ? { poses: brand.poses } : {}),
    do: brand.do,
    dont: brand.dont,
  };
  const templates = variant.shots.map((s) => s.title);
  return [
    `Plan ${frames} photo frames for the "${variant.label}" deliverable (${variant.ratio}) of this product: ${brief.product}.`,
    brief.request ? `The user's request: ${brief.request}` : "The user gave no extra request.",
    person
      ? "Each frame shows a model wearing the product."
      : "Frames show the product only, with no person.",
    variant.plainBackground ? "The backdrop is a plain seamless color; do not invent locations." : "",
    variant.copySpace ? `Keep this empty for text: ${variant.copySpace}.` : "",
    `Typical frames for this deliverable: ${templates.join("; ")}. Use them as inspiration, not a checklist.`,
    "Brand facts (JSON):",
    JSON.stringify(facts),
    "Rules: every frame must be different. In `scene` say only what is in the frame and what happens. Do not mention lighting, lens, film or colors, they are added later from the brand. `setting` is the place; follow the brand's locations unless the request names another place. Respect the brand's dont list.",
    'Reply with JSON only, in this exact shape: {"shots":[{"title":"short title","framing":"wide|full|medium|close|detail|flat","scene":"what the frame shows","setting":"where"}]}',
  ]
    .filter(Boolean)
    .join("\n");
}

/**
 * Lets the user's own model plan the frames. Throws when the model fails or
 * answers with something unusable; the caller decides on the fallback.
 */
export async function planShotsWithModel(
  provider: Provider,
  brand: Brand,
  variant: ChannelVariant,
  brief: ShotBrief,
  creativity: Creativity = "balanced",
): Promise<ShotPlan> {
  const frames = brief.frames ?? variant.shots.length;
  const reply = await provider.generateText({
    system: "You are a creative director who plans fashion photo shoots. You reply with JSON only.",
    prompt: planningPrompt(brand, variant, brief, frames),
    temperature: TEMPERATURE[creativity],
    maxTokens: 2500,
    json: true,
  });

  const parsed = planSchema.parse(extractJson(reply));
  const warnings: string[] = [];
  if (parsed.shots.length < frames) {
    warnings.push(`${variant.id}: the model planned ${parsed.shots.length} frames, not ${frames}.`);
  }
  const shots: Shot[] = parsed.shots.slice(0, frames).map((s, i) => ({
    index: i + 1,
    title: s.title,
    framing: s.framing,
    scene: s.scene,
    ...(s.setting ? { setting: s.setting } : {}),
  }));
  return { shots, warnings };
}
