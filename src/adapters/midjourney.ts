import { parseRatio } from "../presets/channels.js";
import type { AdapterInput, ImageModelAdapter, PromptOutput } from "../generate/types.js";
import { MIDJOURNEY } from "./constants.js";
import { framingPhrase, imageType, materialsPhrase, paletteNames, resolve } from "./shared.js";

/**
 * Midjourney: comma-separated descriptive phrases, parameters at the end.
 * Negatives go through --no (still supported; the docs prefer positive wording).
 */
export const midjourney: ImageModelAdapter = {
  id: "midjourney",
  label: "Midjourney",
  write(input: AdapterInput): PromptOutput {
    const r = resolve(input);
    const { style } = r;
    const { w, h } = parseRatio(input.variant.ratio);
    const notes = [...r.notes];

    const body = [
      imageType(r).toLowerCase(),
      input.shot.scene,
      framingPhrase(input.shot.framing),
      style.setting,
      style.lighting,
      style.camera,
      ...(style.casting ? [`model: ${style.casting}`] : []),
      `color palette of ${paletteNames(style)}`,
      ...(style.materials.length ? [materialsPhrase(style, 2)] : []),
      ...style.composition.slice(0, 2),
      ...(style.copySpace ? [style.copySpace] : []),
      style.mood.join(", "),
    ];

    const params: Record<string, string | number> = {
      ar: `${w}:${h}`,
      v: MIDJOURNEY.versionFlag.replace("--v ", ""),
      raw: "on",
    };
    if (Math.max(w, h) / Math.min(w, h) > MIDJOURNEY.maxRatio) {
      notes.push(`Ratio ${w}:${h} is wider than the Midjourney maximum of ${MIDJOURNEY.maxRatio}:1.`);
    }

    const negative = r.avoid.join(", ");
    const flags = [`--ar ${w}:${h}`, MIDJOURNEY.versionFlag, MIDJOURNEY.rawFlag];
    if (negative) flags.push(`--no ${negative}`);
    const prompt = `${body.join(", ")} ${flags.join(" ")}`;

    if (prompt.length > MIDJOURNEY.softPromptLimit) {
      notes.push(
        `Prompt is ${prompt.length} characters; Midjourney V8.x shortens text over ${MIDJOURNEY.softPromptLimit}.`,
      );
    }

    return {
      model: "midjourney",
      shot: input.shot.index,
      title: input.shot.title,
      prompt,
      ...(negative ? { negative } : {}),
      params,
      notes,
    };
  },
};
