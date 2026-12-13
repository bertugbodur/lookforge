import type { ChannelVariant } from "../presets/channels.js";
import type { ImageInput, Provider } from "../providers/types.js";
import type { Brand } from "../schema/index.js";
import type { Pixels } from "./color.js";
import { collectFixes, type ImageReport } from "./report.js";
import { assess, runLocalChecks, type Criterion } from "./score.js";
import { visionCheck } from "./vision.js";

export * from "./color.js";
export * from "./criteria.js";
export * from "./report.js";
export * from "./score.js";
export * from "./vision.js";

export interface CheckImageInput {
  brand: Brand;
  /** Shown in the report. */
  file: string;
  pixels: Pixels;
  variants: ChannelVariant[];
  /** Add the connected model's opinion. `image` is what gets sent to it. */
  model?: { provider: Provider; image: ImageInput };
}

/**
 * Checks one picture. The local checks always run; a model failure is recorded in
 * the report and never stops the batch.
 */
export async function checkImage(input: CheckImageInput): Promise<ImageReport> {
  const { brand, pixels } = input;
  const local = runLocalChecks(pixels, brand, input.variants);
  const criteria: Criterion[] = [...local.criteria];

  let vision: ImageReport["vision"];
  let visionError: string | undefined;
  if (input.model) {
    try {
      vision = await visionCheck(input.model.provider, brand, input.model.image);
      criteria.push({
        id: "light",
        label: "Light",
        score: vision.light.score,
        reason: vision.light.reason || "No reason given.",
        source: "model",
      });
    } catch (error) {
      // Provider errors are already safe to show (no keys, no remote text).
      visionError = error instanceof Error ? error.message : "the model gave no usable answer";
    }
  }

  const broken = vision?.rules.filter((r) => r.verdict === "fail").map((r) => r.statement) ?? [];
  const verdict = assess(brand, criteria, broken, local.palette.forbiddenHits);
  return {
    file: input.file,
    width: pixels.width,
    height: pixels.height,
    score: verdict.score,
    status: verdict.status,
    ...(verdict.held ? { held: verdict.held } : {}),
    criteria: verdict.criteria,
    fixes: collectFixes({
      palette: local.palette,
      framing: local.framing,
      resolution: local.resolution,
      exposure: local.exposure,
      vision,
    }),
    palette: local.palette,
    framing: local.framing,
    resolution: local.resolution,
    exposure: local.exposure,
    ...(vision ? { vision } : {}),
    ...(visionError ? { visionError } : {}),
  };
}
