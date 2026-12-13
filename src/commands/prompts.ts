import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { parseImageModels } from "../adapters/index.js";
import { buildPack } from "../generate/pack.js";
import { renderJson, renderMarkdown } from "../generate/render.js";
import type { Creativity } from "../providers/types.js";
import { formatIssue, parseBrandYaml } from "../schema/index.js";
import { slug, type Io } from "./io.js";
import { connectModel } from "./model-option.js";

export interface PromptsOptions {
  channel: string;
  product: string;
  /** Image models to write for, comma separated. Default: all four. */
  for?: string;
  request?: string;
  frames?: string;
  /** A connected AI to plan the frames, as provider:model-id. */
  model?: string;
  creativity?: string;
  out?: string;
  /** Also print the Markdown pack. */
  print?: boolean;
}

type Env = Record<string, string | undefined>;

/** `lookforge prompts`: write prompt packs for one brand, channel and product. */
export async function runPrompts(
  file: string,
  options: PromptsOptions,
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
  if (parsed.conflicts.length > 0) {
    io.err(
      `note: ${file} has ${parsed.conflicts.length} conflicting rule(s). Run "lookforge validate ${file}" to see them.`,
    );
  }

  let frames: number | undefined;
  if (options.frames !== undefined) {
    frames = Number(options.frames);
    if (!Number.isInteger(frames) || frames < 1 || frames > 24) {
      io.err("--frames must be a whole number from 1 to 24.");
      return 1;
    }
  }
  const creativity = (options.creativity ?? "balanced") as Creativity;
  if (!["strict", "balanced", "loose"].includes(creativity)) {
    io.err("--creativity must be strict, balanced or loose.");
    return 1;
  }

  let adapters;
  let channels: string[];
  try {
    adapters = parseImageModels(options.for);
    channels = options.channel.split(",").map((s) => s.trim()).filter(Boolean);
  } catch (error) {
    io.err(error instanceof Error ? error.message : "Invalid options.");
    return 1;
  }

  let planner;
  if (options.model) {
    const target = connectModel(options.model, env, io);
    if (!target) return 1;
    planner = {
      provider: target.provider,
      providerId: target.id,
      model: target.model,
      creativity,
    };
  }

  let pack;
  try {
    pack = await buildPack({
      brand: parsed.brand,
      channels,
      brief: {
        product: options.product,
        ...(options.request ? { request: options.request } : {}),
        ...(frames !== undefined ? { frames } : {}),
      },
      adapters,
      ...(planner ? { planner } : {}),
    });
  } catch (error) {
    io.err(error instanceof Error ? error.message : "Could not build the prompt pack.");
    return 1;
  }

  const outDir = options.out ?? "out";
  const base = `prompts-${slug(parsed.brand.name) || "brand"}-${slug(options.channel) || "all"}`;
  const mdPath = join(outDir, `${base}.md`);
  const jsonPath = join(outDir, `${base}.json`);
  try {
    if (!existsSync(outDir)) mkdirSync(outDir, { recursive: true });
    writeFileSync(mdPath, renderMarkdown(pack));
    writeFileSync(jsonPath, renderJson(pack));
  } catch {
    io.err(`Could not write to ${outDir}. Check that the folder is writable.`);
    return 1;
  }

  const total = pack.variants.reduce((n, v) => n + v.prompts.length, 0);
  const frameCount = pack.variants.reduce((n, v) => n + v.shots.length, 0);
  io.out(
    `${parsed.brand.name}: ${total} prompt${total === 1 ? "" : "s"} for ${frameCount} frame${frameCount === 1 ? "" : "s"} (${pack.models.join(", ")}), planned by ${
      pack.planner.kind === "model" ? `${pack.planner.provider}:${pack.planner.model}` : "built-in templates"
    }.`,
  );
  io.out(`  ${mdPath}`);
  io.out(`  ${jsonPath}`);
  for (const w of pack.warnings) io.err(`  warning: ${w}`);
  if (options.print) io.out(`\n${renderMarkdown(pack)}`);
  return 0;
}
