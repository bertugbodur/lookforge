import type { ImageModelAdapter, ImageModelId } from "../generate/types.js";
import { flux } from "./flux.js";
import { gemini } from "./gemini.js";
import { gptImage } from "./gpt-image.js";
import { midjourney } from "./midjourney.js";

export const ADAPTERS: Record<ImageModelId, ImageModelAdapter> = {
  midjourney,
  flux,
  gemini,
  "gpt-image": gptImage,
};

export const IMAGE_MODEL_IDS = Object.keys(ADAPTERS) as ImageModelId[];

/** Parses "midjourney,flux" into adapters. Throws a readable error for unknown names. */
export function parseImageModels(value: string | undefined): ImageModelAdapter[] {
  if (!value || !value.trim()) return IMAGE_MODEL_IDS.map((id) => ADAPTERS[id]);
  const ids = value
    .split(",")
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean);
  return [...new Set(ids)].map((id) => {
    const adapter = (ADAPTERS as Record<string, ImageModelAdapter | undefined>)[id];
    if (!adapter) {
      throw new Error(`Unknown image model "${id}". Choose from: ${IMAGE_MODEL_IDS.join(", ")}.`);
    }
    return adapter;
  });
}

export * from "./constants.js";
