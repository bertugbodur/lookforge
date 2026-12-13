import type { ChannelVariant } from "../presets/channels.js";
import { resolveChannel } from "../presets/channels.js";
import type { Creativity, Provider } from "../providers/types.js";
import type { Brand } from "../schema/index.js";
import { planShotsWithModel } from "./ai.js";
import { planShots } from "./shots.js";
import type { ImageModelAdapter, ImageModelId, PromptOutput, Shot, ShotBrief } from "./types.js";

export interface PackVariant {
  id: string;
  label: string;
  ratio: string;
  shots: Shot[];
  prompts: PromptOutput[];
}

export interface PromptPack {
  brand: { name: string; segment: string };
  product: string;
  request?: string;
  models: ImageModelId[];
  /** Who planned the frames: fixed templates or the user's own model. */
  planner: { kind: "templates" } | { kind: "model"; provider: string; model: string };
  variants: PackVariant[];
  warnings: string[];
}

export interface BuildPackOptions {
  brand: Brand;
  /** Channel or variant names, for example ["lookbook"] or ["ecom", "instagram/story"]. */
  channels: string[];
  brief: ShotBrief;
  adapters: ImageModelAdapter[];
  /** A connected model to plan the frames. Without it, templates are used. */
  planner?: { provider: Provider; providerId: string; model: string; creativity?: Creativity };
}

/** Resolves channel names to unique variants, keeping the order given. */
export function resolveVariants(channels: string[]): ChannelVariant[] {
  const seen = new Set<string>();
  const out: ChannelVariant[] = [];
  for (const name of channels) {
    for (const v of resolveChannel(name)) {
      if (!seen.has(v.id)) {
        seen.add(v.id);
        out.push(v);
      }
    }
  }
  return out;
}

/**
 * Builds the prompt pack. With a planner model the frames come from it; if the
 * model fails the templates take over and a warning says so, so the pack never
 * silently depends on a broken connection.
 */
export async function buildPack(options: BuildPackOptions): Promise<PromptPack> {
  const { brand, brief, adapters, planner } = options;
  const warnings: string[] = [];
  const variants: PackVariant[] = [];

  for (const variant of resolveVariants(options.channels)) {
    let plan: ReturnType<typeof planShots> | undefined;

    if (planner) {
      try {
        plan = await planShotsWithModel(planner.provider, brand, variant, brief, planner.creativity);
      } catch (error) {
        const reason = error instanceof Error ? error.message : "unknown error";
        warnings.push(
          `${variant.id}: planning with ${planner.providerId} failed (${reason}). Used the built-in templates instead.`,
        );
      }
    }
    plan ??= planShots(brand, variant, brief);
    warnings.push(...plan.warnings);

    const prompts = plan.shots.flatMap((shot) =>
      adapters.map((adapter) => adapter.write({ brand, variant, shot })),
    );
    variants.push({
      id: variant.id,
      label: variant.label,
      ratio: variant.ratio,
      shots: plan.shots,
      prompts,
    });
  }

  return {
    brand: { name: brand.name, segment: brand.segment },
    product: brief.product,
    ...(brief.request ? { request: brief.request } : {}),
    models: adapters.map((a) => a.id),
    planner: planner
      ? { kind: "model", provider: planner.providerId, model: planner.model }
      : { kind: "templates" },
    variants,
    warnings: [...new Set(warnings)],
  };
}
