import type { AdapterInput, ImageModelAdapter, PromptOutput } from "../generate/types.js";
import { FLUX } from "./constants.js";
import { avoidSentence, naturalBody, resolve } from "./shared.js";

/**
 * Flux: natural-language sentences, most important first, hex colors bound to
 * named colors. FLUX 3.1 Image has no negative prompt, so the avoid-list is
 * written into the prompt and the user is told.
 */
export const flux: ImageModelAdapter = {
  id: "flux",
  label: "Flux",
  write(input: AdapterInput): PromptOutput {
    const r = resolve(input);
    const notes = [...r.notes];
    const lines = naturalBody(r, { hex: true });

    const avoid = avoidSentence(r.avoid);
    if (avoid) {
      lines.push(avoid);
      notes.push(
        "Flux has no negative prompt, so the avoid-list is written into the prompt. It can be less reliable than a real negative.",
      );
    }

    const ratio = input.variant.ratio;
    if (!(FLUX.aspectRatios as readonly string[]).includes(ratio)) {
      notes.push(`Ratio ${ratio} is not in the Flux aspect_ratio list; use width and height instead.`);
    }

    return {
      model: "flux",
      shot: input.shot.index,
      title: input.shot.title,
      prompt: lines.join(" "),
      params: { model: FLUX.model, aspect_ratio: ratio },
      notes,
    };
  },
};
