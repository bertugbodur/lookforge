import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import {
  buildShotlist,
  renderShotlistCsv,
  renderShotlistMarkdown,
} from "../generate/shotlist.js";
import { formatIssue, parseBrandYaml } from "../schema/index.js";
import { slug, type Io } from "./io.js";

export interface ShotlistCommandOptions {
  collection?: string;
  /** Comma separated channels or variants. Default: all five channels. */
  channels?: string;
  /** Comma separated product names. */
  products?: string;
  frames?: string;
  out?: string;
  /** Also print the Markdown list. */
  print?: boolean;
}

const DEFAULT_CHANNELS = "ecom,lookbook,campaign,instagram,banner";

const split = (s: string) =>
  s
    .split(",")
    .map((x) => x.trim())
    .filter(Boolean);

/** `lookforge shotlist`: a CSV and Markdown shot list per channel and product. */
export function runShotlist(file: string, options: ShotlistCommandOptions, io: Io): number {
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

  let frames: number | undefined;
  if (options.frames !== undefined) {
    frames = Number(options.frames);
    if (!Number.isInteger(frames) || frames < 1 || frames > 24) {
      io.err("--frames must be a whole number from 1 to 24.");
      return 1;
    }
  }

  const products = split(options.products ?? "Product");
  if (products.length === 0) {
    io.err('--products needs at least one name, for example --products "wool coat, parka".');
    return 1;
  }
  const channels = split(options.channels ?? DEFAULT_CHANNELS);
  const collection = options.collection?.trim() || undefined;

  let list;
  try {
    list = buildShotlist({
      brand: parsed.brand,
      channels,
      products,
      ...(collection ? { collection } : {}),
      ...(frames !== undefined ? { frames } : {}),
    });
  } catch (error) {
    io.err(error instanceof Error ? error.message : "Could not build the shot list.");
    return 1;
  }

  const outDir = options.out ?? "out";
  const base = ["shotlist", slug(parsed.brand.name) || "brand", collection ? slug(collection) : ""]
    .filter(Boolean)
    .join("-");
  const csvPath = join(outDir, `${base}.csv`);
  const mdPath = join(outDir, `${base}.md`);
  try {
    if (!existsSync(outDir)) mkdirSync(outDir, { recursive: true });
    writeFileSync(csvPath, renderShotlistCsv(list));
    writeFileSync(mdPath, renderShotlistMarkdown(list));
  } catch {
    io.err(`Could not write to ${outDir}. Check that the folder is writable.`);
    return 1;
  }

  io.out(
    `${parsed.brand.name}${collection ? ` · ${collection}` : ""}: ${list.totalFrames} frame${list.totalFrames === 1 ? "" : "s"} across ${list.deliverables.length} deliverable${list.deliverables.length === 1 ? "" : "s"}.`,
  );
  io.out(`  ${csvPath}`);
  io.out(`  ${mdPath}`);
  for (const w of list.warnings) io.err(`  warning: ${w}`);
  if (options.print) io.out(`\n${renderShotlistMarkdown(list)}`);
  return 0;
}
