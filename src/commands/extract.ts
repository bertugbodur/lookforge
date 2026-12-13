import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { basename, dirname, join } from "node:path";
import { IMAGE_EXTENSIONS, listImages, loadPixels, prepareForModel } from "../check/image.js";
import { buildDraft, estimateHardness, suggestWithModel, type Suggestion } from "../extract/draft.js";
import { extractPalette } from "../extract/palette.js";
import type { Pixels } from "../check/color.js";
import type { ImageInput } from "../providers/types.js";
import { validateBrand } from "../schema/index.js";
import type { Io } from "./io.js";
import { connectModel } from "./model-option.js";

export interface ExtractOptions {
  /** Where to write the draft. */
  out?: string;
  /** Brand name for the draft. */
  name?: string;
  /** A connected vision model, as provider:model-id. */
  model?: string;
  force?: boolean;
}

type Env = Record<string, string | undefined>;

/** The model sees at most this many references; the palette uses all of them. */
const MODEL_IMAGES = 10;
const MAX_REFERENCES = 30;

/** `lookforge extract`: a draft brand.yaml from a folder of reference images. */
export async function runExtract(folder: string, options: ExtractOptions, env: Env, io: Io): Promise<number> {
  const out = options.out ?? "brand.yaml";
  if (existsSync(out) && !options.force) {
    io.err(`${out} already exists. Pick another --out or add --force to overwrite it.`);
    return 1;
  }

  let files: string[];
  try {
    files = listImages(folder);
  } catch {
    io.err(`Cannot read ${folder}. Give a folder of reference images.`);
    return 1;
  }
  if (files.length === 0) {
    io.err(`No images found in ${folder}. lookforge reads ${IMAGE_EXTENSIONS.join(", ")}.`);
    return 1;
  }
  if (files.length > MAX_REFERENCES) {
    io.err(`  note: ${files.length} images found, using the first ${MAX_REFERENCES}.`);
    files = files.slice(0, MAX_REFERENCES);
  }

  const connected = options.model ? connectModel(options.model, env, io) : undefined;
  if (options.model && !connected) return 1;
  if (connected && !connected.provider.analyzeImage) {
    io.err(`${connected.provider.label} cannot read images. Pick a model that can see, or leave out --model.`);
    return 1;
  }

  const pixels: Pixels[] = [];
  const used: string[] = [];
  for (const path of files) {
    try {
      pixels.push(await loadPixels(path));
      used.push(path);
    } catch {
      io.err(`  warning: skipped ${basename(path)}: it could not be read as an image.`);
    }
  }
  if (pixels.length === 0) {
    io.err("None of the files could be read as images.");
    return 1;
  }
  if (pixels.length < 3) io.err("  note: 5 to 10 references give a steadier palette than this.");

  const palette = extractPalette(pixels);
  if (palette.length === 0) {
    io.err("No colors could be measured (the images may be fully transparent).");
    return 1;
  }

  const warnings: string[] = [];
  let suggestion: Suggestion | undefined;
  if (connected) {
    try {
      const images: ImageInput[] = [];
      for (const path of used.slice(0, MODEL_IMAGES)) images.push(await prepareForModel(path, 768));
      suggestion = await suggestWithModel(connected.provider, images, palette);
    } catch (error) {
      warnings.push(
        `the model did not give a usable suggestion (${error instanceof Error ? error.message : "unknown error"}); the draft has the palette only.`,
      );
    }
  }

  const draft = buildDraft({
    name: options.name ?? "New Brand",
    palette,
    hardness: estimateHardness(pixels),
    references: used.map((p) => p.replace(/\\/g, "/")),
    ...(suggestion ? { suggestion } : {}),
  });
  const check = validateBrand(draft.brand);
  if (!check.ok) {
    io.err("Could not build a valid brand file from these references.");
    return 1;
  }

  try {
    const dir = dirname(out);
    if (!existsSync(dir)) mkdirSync(dir, { recursive: true });
    writeFileSync(out, draft.yaml);
  } catch {
    io.err(`Could not write ${out}. Check that the folder is writable.`);
    return 1;
  }

  io.out(`Wrote ${out} from ${pixels.length} reference${pixels.length === 1 ? "" : "s"} (palette: ${palette.map((c) => `${c.name} ${c.hex}`).join(", ")}).`);
  io.out(
    connected && suggestion
      ? `  Light, camera, mood and rules were suggested by ${connected.label}. Check them.`
      : "  No model was used: light, camera and mood hold defaults. Add --model <provider:model-id> for suggestions.",
  );
  if (draft.todos.length > 0) io.out(`  Fill in: ${draft.todos.join(", ")} (search for TODO).`);
  for (const w of warnings) io.err(`  warning: ${w}`);
  io.out(`  Then run: lookforge validate ${join(out)}`);
  return 0;
}
