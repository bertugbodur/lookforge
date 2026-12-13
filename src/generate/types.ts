import type { Brand } from "../schema/index.js";
import type { ChannelVariant, Framing } from "../presets/channels.js";

/** One planned frame, before it is written for a specific image model. */
export interface Shot {
  /** 1-based position in the pack. */
  index: number;
  title: string;
  framing: Framing;
  /** What the frame shows, in plain English, without brand style words. */
  scene: string;
  /** Where it happens, when the user or a model chose a place. Otherwise the brand's backgrounds are used. */
  setting?: string;
}

/** What the user asked for. */
export interface ShotBrief {
  product: string;
  /** Free-text request, for example "6 frames, sunset in the desert". */
  request?: string;
  /** How many frames. Defaults to the number of templates in the variant. */
  frames?: number;
}

/** The image models lookforge can write prompts for. */
export type ImageModelId = "midjourney" | "flux" | "gemini" | "gpt-image";

export interface AdapterInput {
  brand: Brand;
  variant: ChannelVariant;
  shot: Shot;
}

/** One written prompt for one image model. */
export interface PromptOutput {
  model: ImageModelId;
  shot: number;
  title: string;
  /** The prompt to paste into the model. */
  prompt: string;
  /** Negative prompt text, when the model has a place for it. */
  negative?: string;
  /** Model parameters, already in the prompt text where the model needs that. */
  params: Record<string, string | number>;
  /** Gemini only: an instruction to edit an existing image toward the brand. */
  edit?: string;
  /** Short notes for the user (for example how avoid-rules were handled). */
  notes: string[];
}

export interface ImageModelAdapter {
  id: ImageModelId;
  label: string;
  write(input: AdapterInput): PromptOutput;
}
