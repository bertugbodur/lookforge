import type { Pixels } from "@core/check/color.js";
import type { ImageInput } from "@core/providers/types.js";

/**
 * Image decoding in the browser with a Canvas. The CLI does the same job with sharp
 * (src/check/image.ts): turn the picture upright, sRGB, RGBA, then hand the pixels to
 * the shared check code, so both give the same numbers.
 */

/** Pictures bigger than this are scaled down first so the tab does not run out of memory. */
const MAX_PIXELS = 50_000_000;

function context(width: number, height: number): { canvas: HTMLCanvasElement; ctx: CanvasRenderingContext2D } {
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d", { willReadFrequently: true, colorSpace: "srgb" });
  if (!ctx) throw new Error("This browser cannot read image pixels.");
  return { canvas, ctx };
}

async function decode(file: Blob): Promise<ImageBitmap> {
  try {
    return await createImageBitmap(file, { imageOrientation: "from-image" });
  } catch {
    throw new Error("This file could not be read as an image.");
  }
}

/** Full-size RGBA pixels, turned upright by the file's orientation tag. */
export async function decodePixels(file: Blob): Promise<Pixels> {
  const bitmap = await decode(file);
  try {
    const scale = bitmap.width * bitmap.height > MAX_PIXELS ? Math.sqrt(MAX_PIXELS / (bitmap.width * bitmap.height)) : 1;
    const width = Math.max(1, Math.round(bitmap.width * scale));
    const height = Math.max(1, Math.round(bitmap.height * scale));
    const { ctx } = context(width, height);
    ctx.drawImage(bitmap, 0, 0, width, height);
    const image = ctx.getImageData(0, 0, width, height);
    return { data: image.data, width, height };
  } finally {
    bitmap.close();
  }
}

function toBase64(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer);
  let binary = "";
  for (let i = 0; i < bytes.length; i += 0x8000) {
    binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  }
  return btoa(binary);
}

/** A smaller JPEG for a model, so a 6000px render does not become a huge request. */
export async function prepareForModel(file: Blob, maxEdge = 1568): Promise<ImageInput> {
  const bitmap = await decode(file);
  try {
    const scale = Math.min(1, maxEdge / Math.max(bitmap.width, bitmap.height));
    const width = Math.max(1, Math.round(bitmap.width * scale));
    const height = Math.max(1, Math.round(bitmap.height * scale));
    const { canvas, ctx } = context(width, height);
    ctx.fillStyle = "#FFFFFF";
    ctx.fillRect(0, 0, width, height);
    ctx.drawImage(bitmap, 0, 0, width, height);
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/jpeg", 0.85));
    if (!blob) throw new Error("This picture could not be prepared for the model.");
    return { mediaType: "image/jpeg", base64: toBase64(await blob.arrayBuffer()) };
  } finally {
    bitmap.close();
  }
}
