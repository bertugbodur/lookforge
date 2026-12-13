import type { Brand } from "../schema/index.js";
import type { ChannelVariant, ShotTemplate } from "../presets/channels.js";
import type { Shot, ShotBrief } from "./types.js";

export interface ShotPlan {
  shots: Shot[];
  /** Things the user should know, for example that fewer frames were possible. */
  warnings: string[];
}

/** True when this brand and variant put a person in the frame. */
export function hasPerson(brand: Brand, variant: ChannelVariant): boolean {
  return variant.showsModel && (brand.casting !== undefined || brand.poses !== undefined);
}

/**
 * Plans the frames without any AI model, from the variant's templates.
 * The free-text request, if any, is used as the setting for every frame.
 */
export function planShots(brand: Brand, variant: ChannelVariant, brief: ShotBrief): ShotPlan {
  const warnings: string[] = [];
  const person = hasPerson(brand, variant);
  const templates = variant.shots;

  if (variant.showsModel && !person) {
    warnings.push(
      `${variant.id}: the brand has no casting or poses, so frames show the product without a person.`,
    );
  }

  let count = brief.frames ?? templates.length;
  if (count > templates.length) {
    warnings.push(
      `${variant.id}: only ${templates.length} frame templates exist, so ${templates.length} frames are planned (not ${count}). Connect a model with --model for more.`,
    );
    count = templates.length;
  }

  const request = brief.request?.trim();
  const shots = templates.slice(0, Math.max(1, count)).map((t, i) =>
    toShot(t, i + 1, brief.product, person, request),
  );
  return { shots, warnings };
}

function toShot(
  t: ShotTemplate,
  index: number,
  product: string,
  person: boolean,
  setting: string | undefined,
): Shot {
  const scene = person
    ? `a model wearing the ${product}, ${t.modelAction}`
    : `the ${product}, ${t.productAction}`;
  return {
    index,
    title: t.title,
    framing: t.framing,
    scene,
    ...(setting ? { setting } : {}),
  };
}
