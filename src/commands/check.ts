import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { basename, extname, join } from "node:path";
import {
  checkImage,
  countBatch,
  renderImageJson,
  renderImageMarkdown,
  renderSummaryJson,
  renderSummaryMarkdown,
  type BatchReport,
  type ImageReport,
} from "../check/index.js";
import { IMAGE_EXTENSIONS, listImages, loadPixels, prepareForModel } from "../check/image.js";
import { resolveChannel, type ChannelVariant } from "../presets/channels.js";
import { formatIssue, parseBrandYaml } from "../schema/index.js";
import { slug, type Io } from "./io.js";
import { connectModel, type ConnectedModel } from "./model-option.js";

export interface CheckCommandOptions {
  /** Channel or deliverable the renders are for, comma separated. */
  channel: string;
  /** A connected vision model, as provider:model-id. */
  model?: string;
  out?: string;
}

type Env = Record<string, string | undefined>;

/** One file name per image, without clashes (a.png and a.jpg both become a). */
function reportNames(files: string[]): string[] {
  const stems = files.map((f) => basename(f, extname(f)));
  return files.map((f, i) => {
    const stem = stems[i]!;
    const clash = stems.filter((s) => s === stem).length > 1;
    return slug(clash ? basename(f) : stem) || `image-${i + 1}`;
  });
}

/** `lookforge check`: local checks, plus the connected model's look at the light. */
export async function runCheck(
  file: string,
  target: string,
  options: CheckCommandOptions,
  env: Env,
  io: Io,
): Promise<number> {
  let source: string;
  try {
    source = readFileSync(file, "utf8");
  } catch {
    io.err(`Cannot read ${file}. Check the path.`);
    return 1;
  }
  const parsed = parseBrandYaml(source);
  if (!parsed.ok) {
    io.err(`${file}: the brand file is not valid. Run "lookforge validate ${file}" for details.`);
    for (const issue of parsed.issues.slice(0, 5)) io.err(`  ${formatIssue(issue)}`);
    return 1;
  }
  const brand = parsed.brand;

  let variants: ChannelVariant[];
  try {
    const found = options.channel
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean)
      .flatMap((name) => resolveChannel(name));
    variants = [...new Map(found.map((v) => [v.id, v])).values()];
    if (variants.length === 0) throw new Error("--channel needs at least one channel.");
  } catch (error) {
    io.err(error instanceof Error ? error.message : "Invalid --channel.");
    return 1;
  }

  let files: string[];
  try {
    files = listImages(target);
  } catch {
    io.err(`Cannot read ${target}. Give a folder of renders or one image file.`);
    return 1;
  }
  if (files.length === 0) {
    io.err(`No images found in ${target}. lookforge reads ${IMAGE_EXTENSIONS.join(", ")}.`);
    return 1;
  }

  let connected: ConnectedModel | undefined;
  if (options.model) {
    connected = connectModel(options.model, env, io);
    if (!connected) return 1;
    if (!connected.provider.analyzeImage) {
      io.err(`${connected.provider.label} cannot read images. Pick a model that can see, or leave out --model.`);
      return 1;
    }
  }

  const names = reportNames(files);
  const images: ImageReport[] = [];
  const kept: string[] = [];
  for (const [i, path] of files.entries()) {
    const label = basename(path);
    try {
      const pixels = await loadPixels(path);
      const model = connected ? { provider: connected.provider, image: await prepareForModel(path) } : undefined;
      images.push(await checkImage({ brand, file: label, pixels, variants, ...(model ? { model } : {}) }));
      kept.push(names[i]!);
    } catch {
      io.err(`  warning: skipped ${label}: it could not be read as an image.`);
    }
  }
  if (images.length === 0) {
    io.err("None of the files could be read as images.");
    return 1;
  }

  const channelLabel = variants.length === 1 ? variants[0]!.id : options.channel.split(",").map((s) => s.trim()).join(",");
  const batch: BatchReport = {
    brand: brand.name,
    channel: channelLabel,
    ...(connected ? { model: connected.label } : {}),
    images,
  };

  const folder = join(options.out ?? "out", `check-${slug(brand.name) || "brand"}-${slug(channelLabel) || "all"}`);
  try {
    if (!existsSync(folder)) mkdirSync(folder, { recursive: true });
    writeFileSync(join(folder, "summary.md"), renderSummaryMarkdown(batch));
    writeFileSync(join(folder, "summary.json"), renderSummaryJson(batch));
    for (const [i, report] of images.entries()) {
      writeFileSync(join(folder, `${kept[i]}.md`), renderImageMarkdown(brand.name, channelLabel, report));
      writeFileSync(join(folder, `${kept[i]}.json`), renderImageJson(brand.name, channelLabel, report));
    }
  } catch {
    io.err(`Could not write to ${folder}. Check that the folder is writable.`);
    return 1;
  }

  const c = countBatch(images);
  io.out(
    `${brand.name} · ${channelLabel}: ${c.total} image${c.total === 1 ? "" : "s"}, ${c.onBrand} on brand, ${c.fix} fix, ${c.off} off (average ${c.averageScore}).`,
  );
  for (const r of images) io.out(`  ${String(r.score).padStart(3)}  ${r.status.padEnd(8)}  ${r.file}`);
  io.out(`  ${join(folder, "summary.md")}`);
  if (!connected) io.out('  Local checks only. Add --model <provider:model-id> to have your own AI judge the light and the brand rules.');
  for (const r of images) if (r.visionError) io.err(`  warning: ${r.file}: the model did not answer (${r.visionError}).`);
  return 0;
}
