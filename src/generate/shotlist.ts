import type { Framing } from "../presets/channels.js";
import type { Brand } from "../schema/index.js";
import { resolveVariants } from "./pack.js";
import { hasPerson, planShots } from "./shots.js";
import { describeLighting, describeStyle } from "./style.js";

/** One frame to shoot. */
export interface ShotlistRow {
  frame: number;
  title: string;
  framing: Framing;
  /** What the frame shows. */
  subject: string;
  /** Where it is shot. */
  setting: string;
  /** A person is in the frame. */
  model: boolean;
}

/** One deliverable (for example the lookbook) for one product. */
export interface Deliverable {
  variantId: string;
  channel: string;
  label: string;
  ratio: string;
  minLongEdge: number;
  product: string;
  light: string;
  lens: string;
  rows: ShotlistRow[];
}

export interface Shotlist {
  brand: { name: string; segment: string };
  collection?: string;
  products: string[];
  deliverables: Deliverable[];
  totalFrames: number;
  warnings: string[];
}

export interface ShotlistOptions {
  brand: Brand;
  /** Channel or variant names. */
  channels: string[];
  products: string[];
  collection?: string;
  /** Frames per deliverable. Defaults to every template. */
  frames?: number;
}

/**
 * Builds the shot list from the channel templates and the brand. No AI model
 * is involved, so it always works offline.
 */
export function buildShotlist(options: ShotlistOptions): Shotlist {
  const { brand, products } = options;
  const warnings = new Set<string>();
  const deliverables: Deliverable[] = [];

  for (const variant of resolveVariants(options.channels)) {
    const person = hasPerson(brand, variant);
    for (const product of products) {
      const plan = planShots(brand, variant, {
        product,
        ...(options.frames !== undefined ? { frames: options.frames } : {}),
      });
      plan.warnings.forEach((w) => warnings.add(w));

      deliverables.push({
        variantId: variant.id,
        channel: variant.channel,
        label: variant.label,
        ratio: variant.ratio,
        minLongEdge: variant.minLongEdge,
        product,
        light: describeLighting(brand),
        lens: `${brand.camera.focalLengthMm}mm f/${brand.camera.aperture}`,
        rows: plan.shots.map((shot) => ({
          frame: shot.index,
          title: shot.title,
          framing: shot.framing,
          subject: shot.scene,
          setting: describeStyle(brand, variant, shot, person).setting,
          model: person,
        })),
      });
    }
  }

  return {
    brand: { name: brand.name, segment: brand.segment },
    ...(options.collection ? { collection: options.collection } : {}),
    products,
    deliverables,
    totalFrames: deliverables.reduce((n, d) => n + d.rows.length, 0),
    warnings: [...warnings],
  };
}

// --- CSV ---------------------------------------------------------------------

const CSV_COLUMNS = [
  "collection",
  "channel",
  "deliverable",
  "ratio",
  "min_long_edge_px",
  "product",
  "frame",
  "title",
  "framing",
  "subject",
  "setting",
  "light",
  "lens",
  "model_in_frame",
  "status",
] as const;

function csvCell(value: string | number): string {
  const s = String(value);
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

/**
 * RFC 4180 CSV with CRLF line ends and a UTF-8 byte order mark, so Excel reads
 * accented brand names correctly. `status` starts as "todo" for the team to update.
 */
export function renderShotlistCsv(list: Shotlist): string {
  const lines: string[] = [CSV_COLUMNS.join(",")];
  for (const d of list.deliverables) {
    for (const r of d.rows) {
      const cells: (string | number)[] = [
        list.collection ?? "",
        d.channel,
        d.label,
        d.ratio,
        d.minLongEdge,
        d.product,
        r.frame,
        r.title,
        r.framing,
        r.subject,
        r.setting,
        d.light,
        d.lens,
        r.model ? "yes" : "no",
        "todo",
      ];
      lines.push(cells.map(csvCell).join(","));
    }
  }
  return `﻿${lines.join("\r\n")}\r\n`;
}

// --- Markdown ----------------------------------------------------------------

const md = (s: string) => s.replace(/\|/g, "\\|").replace(/\r?\n/g, " ");
const pad = (n: number) => String(n).padStart(2, "0");

export function renderShotlistMarkdown(list: Shotlist): string {
  const out: string[] = [];
  out.push(`# ${list.brand.name}: shot list`);
  out.push("");
  out.push(
    [
      list.collection ? `Collection: ${list.collection}` : undefined,
      `${list.deliverables.length} deliverable${list.deliverables.length === 1 ? "" : "s"}`,
      `${list.totalFrames} frame${list.totalFrames === 1 ? "" : "s"}`,
    ]
      .filter(Boolean)
      .join(" · "),
  );

  if (list.warnings.length) {
    out.push("", "## Warnings");
    for (const w of list.warnings) out.push(`- ${w}`);
  }

  out.push("", "## Summary", "");
  out.push("| Deliverable | Product | Ratio | Frames |", "| --- | --- | --- | ---: |");
  for (const d of list.deliverables) {
    out.push(`| ${md(d.label)} | ${md(d.product)} | ${d.ratio} | ${d.rows.length} |`);
  }
  out.push(`| **Total** | | | **${list.totalFrames}** |`);

  for (const d of list.deliverables) {
    out.push("", `## ${d.label}: ${d.product}`, "");
    out.push(
      `Ratio ${d.ratio} · at least ${d.minLongEdge}px on the long edge · light: ${d.light} · lens: ${d.lens}`,
      "",
    );
    out.push("| # | Frame | Framing | Shows | Setting |", "| ---: | --- | --- | --- | --- |");
    for (const r of d.rows) {
      out.push(`| ${pad(r.frame)} | ${md(r.title)} | ${r.framing} | ${md(r.subject)} | ${md(r.setting)} |`);
    }
  }
  out.push("");
  return out.join("\n");
}
