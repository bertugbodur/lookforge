import { readdirSync, statSync } from "node:fs";
import { extname, join } from "node:path";
import sharp from "sharp";
import type { Pixels } from "./color.js";
import type { ImageInput } from "../providers/types.js";

/** Node-only: decoding images with sharp. The web app does the same job with a Canvas. */

export const IMAGE_EXTENSIONS = [".png", ".jpg", ".jpeg", ".webp", ".avif", ".tif", ".tiff"];

/** Image files in a folder (not its subfolders), or the file itself, sorted by name. */
export function listImages(path: string): string[] {
  const stat = statSync(path);
  if (stat.isFile()) return [path];
  return readdirSync(path)
    .filter((name) => IMAGE_EXTENSIONS.includes(extname(name).toLowerCase()))
    .sort((a, b) => a.localeCompare(b, "en", { numeric: true }))
    .map((name) => join(path, name));
}

/** Full-size sRGB RGBA pixels, turned upright by the file's orientation tag. */
export async function loadPixels(file: string): Promise<Pixels> {
  const { data, info } = await sharp(file)
    .rotate()
    .toColourspace("srgb")
    .ensureAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });
  return { data, width: info.width, height: info.height };
}

/** A smaller JPEG for a model, so a 6000px render does not become a huge request. */
export async function prepareForModel(file: string, maxEdge = 1568): Promise<ImageInput> {
  const buffer = await sharp(file)
    .rotate()
    .flatten({ background: "#ffffff" })
    .resize({ width: maxEdge, height: maxEdge, fit: "inside", withoutEnlargement: true })
    .jpeg({ quality: 85 })
    .toBuffer();
  return { mediaType: "image/jpeg", base64: buffer.toString("base64") };
}
