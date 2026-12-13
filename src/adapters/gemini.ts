import type { AdapterInput, ImageModelAdapter, PromptOutput } from "../generate/types.js";
import type { StyleFacts } from "../generate/style.js";
import { GEMINI_IMAGE } from "./constants.js";
import {
  avoidSentence,
  materialsPhrase,
  naturalBody,
  paletteWithHex,
  resolve,
  sentence,
} from "./shared.js";

/** 1K, 2K or 4K from the channel's minimum long edge. */
export function imageSizeFor(minLongEdge: number): string {
  if (minLongEdge <= 1024) return "1K";
  if (minLongEdge <= 2048) return "2K";
  return "4K";
}

/**
 * The edit instruction follows the documented pattern: name what changes, then
 * say everything else stays the same.
 */
function editInstruction(style: StyleFacts, avoid: string[]): string {
  const parts = [
    "Using the provided image, change only the lighting, color grading and overall look so it matches this brand style.",
    sentence(`Lighting: ${style.lighting}`),
    sentence(`Camera look: ${style.camera}`),
    sentence(`Color palette: ${paletteWithHex(style)}`),
    ...(style.materials.length ? [sentence(`Materials should read as: ${materialsPhrase(style)}`)] : []),
    sentence(`Mood: ${style.mood.join(", ")}`),
    "Keep the subject, pose, composition and framing exactly the same.",
  ];
  const avoidLine = avoidSentence(avoid);
  if (avoidLine) parts.push(avoidLine);
  return parts.join(" ");
}

/**
 * Gemini image models ("Nano Banana"): a narrative paragraph for generation,
 * plus an edit instruction for fixing an existing render. No negative prompt
 * parameter exists, so the avoid-list is written as a sentence.
 */
export const gemini: ImageModelAdapter = {
  id: "gemini",
  label: "Gemini (Nano Banana)",
  write(input: AdapterInput): PromptOutput {
    const r = resolve(input);
    const notes = [...r.notes];
    const lines = naturalBody(r, { hex: true });

    const avoid = avoidSentence(r.avoid);
    if (avoid) {
      lines.push(avoid);
      notes.push(
        "Gemini has no negative prompt parameter, so the avoid-list is written into the prompt.",
      );
    }

    const ratio = input.variant.ratio;
    if (!(GEMINI_IMAGE.aspectRatios as readonly string[]).includes(ratio)) {
      notes.push(`Ratio ${ratio} is not supported by Gemini image models.`);
    }

    return {
      model: "gemini",
      shot: input.shot.index,
      title: input.shot.title,
      prompt: lines.join(" "),
      edit: editInstruction(r.style, r.avoid),
      params: {
        model: GEMINI_IMAGE.model,
        aspectRatio: ratio,
        imageSize: imageSizeFor(input.variant.minLongEdge),
      },
      notes,
    };
  },
};
