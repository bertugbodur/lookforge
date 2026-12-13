import { parseRatio } from "../presets/channels.js";
import type { AdapterInput, ImageModelAdapter, PromptOutput } from "../generate/types.js";
import { GPT_IMAGE } from "./constants.js";
import { avoidSentence, naturalBody, resolve } from "./shared.js";

const roundTo = (n: number, step: number) => Math.max(step, Math.round(n / step) * step);

/**
 * A custom "WxH" size that matches the ratio and the documented limits:
 * both sides multiples of 16, each at most 3840, within 3:1, 0.65 to 8.3 megapixels.
 */
export function sizeFor(ratio: string, minLongEdge: number): string {
  const { w, h } = parseRatio(ratio);
  const longRatio = Math.max(w, h);
  const shortRatio = Math.min(w, h);
  const { sizeStep, maxEdge, minPixels, maxPixels } = GPT_IMAGE;

  let long = Math.min(maxEdge, roundTo(minLongEdge, sizeStep));
  const dims = (l: number) => {
    const s = roundTo((l * shortRatio) / longRatio, sizeStep);
    return { l, s, pixels: l * s };
  };
  let d = dims(long);
  while (d.pixels > maxPixels && long > sizeStep) d = dims((long -= sizeStep));
  while (d.pixels < minPixels && long < maxEdge) d = dims((long += sizeStep));

  return w >= h ? `${d.l}x${d.s}` : `${d.s}x${d.l}`;
}

/** GPT Image: natural language, no negative prompt, so avoid-rules go in as a sentence. */
export const gptImage: ImageModelAdapter = {
  id: "gpt-image",
  label: "GPT Image",
  write(input: AdapterInput): PromptOutput {
    const r = resolve(input);
    const notes = [...r.notes];
    const lines = naturalBody(r, { hex: true });

    const avoid = avoidSentence(r.avoid);
    if (avoid) {
      lines.push(avoid);
      notes.push("GPT Image has no negative prompt, so the avoid-list is written into the prompt.");
    }

    const { w, h } = parseRatio(input.variant.ratio);
    if (Math.max(w, h) / Math.min(w, h) > GPT_IMAGE.maxLongToShort) {
      notes.push(`Ratio ${w}:${h} is wider than the ${GPT_IMAGE.maxLongToShort}:1 limit for GPT Image.`);
    }

    return {
      model: "gpt-image",
      shot: input.shot.index,
      title: input.shot.title,
      prompt: lines.join(" "),
      params: {
        model: GPT_IMAGE.model,
        size: sizeFor(input.variant.ratio, input.variant.minLongEdge),
        quality: GPT_IMAGE.quality,
      },
      notes,
    };
  },
};
