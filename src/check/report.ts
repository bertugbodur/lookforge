import type { ExposureCheck, FramingCheck, PaletteCheck, ResolutionCheck } from "./criteria.js";
import type { Criterion, Status } from "./score.js";
import type { VisionResult } from "./vision.js";

/** Pure: report data in, Markdown or JSON text out. */

export interface ImageReport {
  file: string;
  width: number;
  height: number;
  score: number;
  status: Status;
  held?: string;
  criteria: Criterion[];
  /** What to change, most important first. Empty when the image is clean. */
  fixes: string[];
  palette: PaletteCheck;
  framing: FramingCheck;
  resolution: ResolutionCheck;
  exposure: ExposureCheck;
  vision?: VisionResult;
  /** Set when a model was asked and did not give a usable answer. */
  visionError?: string;
}

export interface BatchReport {
  brand: string;
  channel: string;
  /** "provider:model" when a vision model took part. */
  model?: string;
  images: ImageReport[];
}

export interface BatchCounts {
  total: number;
  onBrand: number;
  fix: number;
  off: number;
  averageScore: number;
}

export function countBatch(images: ImageReport[]): BatchCounts {
  const n = (s: Status) => images.filter((i) => i.status === s).length;
  return {
    total: images.length,
    onBrand: n("on brand"),
    fix: n("fix"),
    off: n("off"),
    averageScore: images.length === 0 ? 0 : Math.round(images.reduce((sum, i) => sum + i.score, 0) / images.length),
  };
}

const cell = (s: string) => s.replace(/\|/g, "\\|").replace(/\r?\n/g, " ");
const pct = (x: number) => `${Math.round(x * 100)}%`;

/**
 * Everything worth changing, most important first: forbidden colors, then the shape
 * (ratio), the palette, the exposure and last the resolution. The model's rule
 * verdicts and light note follow.
 */
export function collectFixes(r: Pick<ImageReport, "palette" | "framing" | "resolution" | "exposure" | "vision">): string[] {
  const fixes: string[] = [];
  for (const h of [...r.palette.forbiddenHits].sort((a, b) => b.share - a.share)) {
    fixes.push(`Forbidden color "${h.name}" (${h.hex}) covers ${pct(h.share)} of the picture, seen as ${h.found}.`);
  }
  fixes.push(...r.framing.findings);
  if (r.palette.meanDeltaE > 15) {
    fixes.push(`Colors drift from the palette (ΔE ${Math.round(r.palette.meanDeltaE * 10) / 10} on average).`);
  }
  fixes.push(...r.exposure.findings, ...r.resolution.findings);
  for (const rule of r.vision?.rules ?? []) {
    if (rule.verdict === "fail") fixes.push(`${rule.statement}${rule.reason ? `: ${rule.reason}` : ""}`);
  }
  if (r.vision && r.vision.light.score < 85 && r.vision.light.reason) fixes.push(`Light: ${r.vision.light.reason}`);
  return fixes;
}

export function renderImageMarkdown(brand: string, channel: string, r: ImageReport): string {
  const lines: string[] = [
    `# ${r.file}`,
    "",
    `${brand} · ${channel} · ${r.width}×${r.height}`,
    "",
    `**Score ${r.score} · ${r.status}**${r.held ? `  \n${r.held}` : ""}`,
    "",
    "| Criterion | Score | Why | Checked by |",
    "| --- | --- | --- | --- |",
    ...r.criteria.map((c) => `| ${cell(c.label)} | ${c.score} | ${cell(c.reason)} | ${c.source === "model" ? "model" : "local"} |`),
  ];
  if (!r.criteria.some((c) => c.id === "light")) {
    lines.push(
      `| Light | n/a | ${r.visionError ? cell(`The model did not answer: ${r.visionError}`) : "Needs a connected model (--model); the score above leaves it out."} | |`,
    );
  }

  lines.push("", "## Dominant colors", "", "| Color | Share | Nearest brand color | ΔE |", "| --- | --- | --- | --- |");
  for (const d of r.palette.dominant) {
    lines.push(`| ${d.hex} | ${pct(d.share)} | ${cell(d.nearestName)} ${d.nearestHex} | ${Math.round(d.deltaE * 10) / 10} |`);
  }
  if (r.palette.unchecked.length > 0) {
    lines.push("", `Not checked locally (no hex given): ${r.palette.unchecked.join(", ")}.`);
  }

  lines.push("", "## To fix", "");
  if (r.fixes.length === 0) lines.push("Nothing to fix.");
  else lines.push(...r.fixes.map((f) => `- ${f}`));

  if (r.vision) {
    lines.push("", "## Model notes", "");
    if (r.vision.summary) lines.push(r.vision.summary, "");
    if (r.vision.rules.length > 0) {
      lines.push("| Rule | Verdict | Why |", "| --- | --- | --- |");
      for (const rule of r.vision.rules) lines.push(`| ${cell(rule.statement)} | ${rule.verdict} | ${cell(rule.reason)} |`);
    }
  }
  return `${lines.join("\n")}\n`;
}

export function renderImageJson(brand: string, channel: string, r: ImageReport): string {
  return `${JSON.stringify({ tool: "lookforge", kind: "check", brand, channel, ...r }, null, 2)}\n`;
}

export function renderSummaryMarkdown(batch: BatchReport): string {
  const c = countBatch(batch.images);
  const lines: string[] = [
    `# Check: ${batch.brand} · ${batch.channel}`,
    "",
    `${c.total} image${c.total === 1 ? "" : "s"} · ${c.onBrand} on brand · ${c.fix} fix · ${c.off} off · average ${c.averageScore}${batch.model ? ` · model ${batch.model}` : " · local checks only"}`,
    "",
    "| Image | Score | Status | Main issue |",
    "| --- | --- | --- | --- |",
    ...batch.images.map(
      (i) => `| ${cell(i.file)} | ${i.score} | ${i.status} | ${cell(i.fixes[0] ?? "")} |`,
    ),
  ];
  return `${lines.join("\n")}\n`;
}

export function renderSummaryJson(batch: BatchReport): string {
  const summary = {
    tool: "lookforge",
    kind: "check-summary",
    brand: batch.brand,
    channel: batch.channel,
    ...(batch.model ? { model: batch.model } : {}),
    counts: countBatch(batch.images),
    images: batch.images.map((i) => ({
      file: i.file,
      score: i.score,
      status: i.status,
      ...(i.fixes[0] ? { mainIssue: i.fixes[0] } : {}),
    })),
  };
  return `${JSON.stringify(summary, null, 2)}\n`;
}
