import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { Io } from "../src/commands/io.js";
import { runShotlist } from "../src/commands/shotlist.js";
import {
  buildShotlist,
  renderShotlistCsv,
  renderShotlistMarkdown,
} from "../src/generate/shotlist.js";
import { ALL_VARIANTS } from "../src/presets/channels.js";
import { parseBrandYaml, type Brand } from "../src/schema/index.js";

const exampleUrl = (name: string) => new URL(`../examples/${name}/brand.yaml`, import.meta.url);
const examplePath = (name: string) => decodeURIComponent(exampleUrl(name).pathname).replace(/^\/([A-Za-z]:)/, "$1");
const brandOf = (name: string): Brand => {
  const r = parseBrandYaml(readFileSync(exampleUrl(name), "utf8"));
  if (!r.ok) throw new Error("invalid example");
  return r.brand;
};

const ALL_CHANNELS = ["ecom", "lookbook", "campaign", "instagram", "banner"];

/** Minimal RFC 4180 reader, to check the CSV round-trips. */
function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let quoted = false;
  const body = text.replace(/^﻿/, "");
  for (let i = 0; i < body.length; i++) {
    const c = body[i]!;
    if (quoted) {
      if (c === '"' && body[i + 1] === '"') {
        cell += '"';
        i++;
      } else if (c === '"') quoted = false;
      else cell += c;
    } else if (c === '"') quoted = true;
    else if (c === ",") {
      row.push(cell);
      cell = "";
    } else if (c === "\r" && body[i + 1] === "\n") {
      row.push(cell);
      rows.push(row);
      row = [];
      cell = "";
      i++;
    } else cell += c;
  }
  return rows;
}

describe("buildShotlist", () => {
  it("makes one deliverable per variant and product", () => {
    const list = buildShotlist({
      brand: brandOf("dune-supply"),
      channels: ["ecom", "lookbook", "instagram"],
      products: ["wool coat", "parka"],
      collection: "AW26",
    });
    expect(list.deliverables).toHaveLength(12);
    expect(list.deliverables.map((d) => d.variantId).slice(0, 4)).toEqual([
      "ecom/packshot", "ecom/packshot", "ecom/on-model-full", "ecom/on-model-full",
    ]);
    expect(list.collection).toBe("AW26");
    expect(list.totalFrames).toBe(52);
    expect(list.totalFrames).toBe(list.deliverables.reduce((n, d) => n + d.rows.length, 0));
  });

  it("carries ratio, size, light and lens from the channel and the brand", () => {
    const [d] = buildShotlist({ brand: brandOf("dune-supply"), channels: ["lookbook"], products: ["coat"] }).deliverables;
    expect(d).toMatchObject({ ratio: "4:5", minLongEdge: 2000, lens: "35mm f/2.8", channel: "lookbook" });
    expect(d?.light).toBe("hard low side light, 3200K, long, defined shadows, golden hour only");
  });

  it("numbers frames from 1 and rotates the brand's locations", () => {
    const [d] = buildShotlist({ brand: brandOf("dune-supply"), channels: ["lookbook"], products: ["coat"] }).deliverables;
    expect(d?.rows.map((r) => r.frame)).toEqual([1, 2, 3, 4, 5, 6]);
    expect(d?.rows.slice(0, 4).map((r) => r.setting)).toEqual([
      "desert dunes at dusk",
      "salt flats at blue hour",
      "empty gas station at night",
      "desert dunes at dusk",
    ]);
  });

  it("uses a plain backdrop and no person for packshots", () => {
    const [d] = buildShotlist({ brand: brandOf("dune-supply"), channels: ["ecom/packshot"], products: ["coat"] }).deliverables;
    expect(d?.rows.every((r) => r.setting === "a plain seamless backdrop in bone" && !r.model)).toBe(true);
  });

  it("caps frames per deliverable and warns when there are not enough templates", () => {
    const capped = buildShotlist({ brand: brandOf("dune-supply"), channels: ["lookbook"], products: ["coat"], frames: 2 });
    expect(capped.totalFrames).toBe(2);
    const many = buildShotlist({ brand: brandOf("dune-supply"), channels: ["lookbook"], products: ["coat"], frames: 20 });
    expect(many.totalFrames).toBe(6);
    expect(many.warnings).toHaveLength(1);
    expect(many.warnings[0]).toMatch(/only 6 frame templates/);
  });

  it("warns once, not once per product, for brands without casting", () => {
    const list = buildShotlist({ brand: brandOf("atelier-kadran"), channels: ["lookbook"], products: ["watch a", "watch b"] });
    expect(list.warnings).toHaveLength(1);
    expect(list.warnings[0]).toMatch(/no casting or poses/);
    expect(list.deliverables.every((d) => d.rows.every((r) => !r.model))).toBe(true);
  });

  it("covers every variant for every example brand", () => {
    for (const example of ["dune-supply", "maison-ornek", "atelier-kadran"]) {
      const list = buildShotlist({ brand: brandOf(example), channels: ALL_CHANNELS, products: ["x"] });
      expect(list.deliverables).toHaveLength(ALL_VARIANTS.length);
      for (const d of list.deliverables) {
        expect(d.rows.length).toBeGreaterThan(0);
        for (const r of d.rows) expect(`${r.title}${r.subject}${r.setting}`).not.toMatch(/undefined|NaN|\[object/);
      }
    }
  });

  it("rejects unknown channels", () => {
    expect(() => buildShotlist({ brand: brandOf("dune-supply"), channels: ["tiktok"], products: ["x"] })).toThrow(/Unknown channel/);
  });
});

describe("CSV", () => {
  const list = buildShotlist({
    brand: brandOf("maison-ornek"),
    channels: ["lookbook", "banner"],
    products: ["wool coat"],
    collection: 'AW26 "Capsule", part 1',
  });
  const csv = renderShotlistCsv(list);

  it("starts with a byte order mark and the header, and ends with CRLF", () => {
    expect(csv.charCodeAt(0)).toBe(0xfeff);
    expect(csv.slice(1).startsWith("collection,channel,deliverable,ratio,min_long_edge_px,product,frame,")).toBe(true);
    expect(csv.endsWith("\r\n")).toBe(true);
    expect(csv).not.toMatch(/[^\r]\n/);
  });

  it("has one row per frame and every row has the header's column count", () => {
    const rows = parseCsv(csv);
    expect(rows).toHaveLength(1 + list.totalFrames);
    for (const r of rows) expect(r).toHaveLength(15);
  });

  it("quotes commas and quotes, and round-trips them", () => {
    const rows = parseCsv(csv);
    expect(rows[1]?.[0]).toBe('AW26 "Capsule", part 1');
    expect(csv).toContain('"AW26 ""Capsule"", part 1"');
    expect(rows[1]?.[3]).toBe("4:5");
    expect(rows[1]?.[4]).toBe("2000");
    expect(rows[1]?.[14]).toBe("todo");
  });

  it("keeps accented names intact", () => {
    expect(renderShotlistCsv(buildShotlist({ brand: brandOf("maison-ornek"), channels: ["banner"], products: ["Örnek ceket"] }))).toContain("Örnek ceket");
  });

  it("leaves the collection column empty when none is given", () => {
    const rows = parseCsv(renderShotlistCsv(buildShotlist({ brand: brandOf("dune-supply"), channels: ["banner"], products: ["x"] })));
    expect(rows[1]?.[0]).toBe("");
  });

  it("handles newlines inside a cell", () => {
    const tricky = buildShotlist({ brand: brandOf("dune-supply"), channels: ["banner"], products: ["line one\nline two"] });
    const rows = parseCsv(renderShotlistCsv(tricky));
    expect(rows[1]?.[5]).toBe("line one\nline two");
    expect(rows).toHaveLength(1 + tricky.totalFrames);
  });
});

describe("Markdown", () => {
  const list = buildShotlist({ brand: brandOf("dune-supply"), channels: ["lookbook", "instagram/story"], products: ["wool coat"], collection: "AW26" });
  const text = renderShotlistMarkdown(list);

  it("has a heading, a summary table and a section per deliverable", () => {
    expect(text).toContain("# Dune Supply: shot list");
    expect(text).toContain("Collection: AW26 · 2 deliverables · 9 frames");
    expect(text).toContain("| Lookbook | wool coat | 4:5 | 6 |");
    expect(text).toContain("| **Total** | | | **9** |");
    expect(text).toContain("## Lookbook: wool coat");
    expect(text).toContain("## Instagram story and reel cover: wool coat");
    expect(text).toContain("| 01 | Wide, in motion | wide |");
    expect(text).toContain("light: hard low side light, 3200K");
  });

  it("escapes pipes so tables stay intact", () => {
    const piped = buildShotlist({ brand: brandOf("dune-supply"), channels: ["banner"], products: ["a|b"] });
    const md = renderShotlistMarkdown(piped);
    expect(md).toContain("a\\|b");
  });

  it("lists warnings", () => {
    const md = renderShotlistMarkdown(buildShotlist({ brand: brandOf("atelier-kadran"), channels: ["lookbook"], products: ["x"] }));
    expect(md).toContain("## Warnings");
    expect(md).toMatch(/- lookbook: the brand has no casting or poses/);
  });

  it("is deterministic", () => {
    expect(renderShotlistMarkdown(list)).toBe(text);
    expect(renderShotlistCsv(list)).toBe(renderShotlistCsv(list));
  });
});

describe("shotlist command", () => {
  let dir: string;
  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), "lookforge-shotlist-"));
  });
  afterEach(() => rmSync(dir, { recursive: true, force: true }));

  const capture = () => {
    const out: string[] = [];
    const err: string[] = [];
    const io: Io = { out: (l) => out.push(l), err: (l) => err.push(l) };
    return { io, out, err };
  };

  it("writes a CSV and a Markdown file named after brand and collection", () => {
    const { io, out } = capture();
    const code = runShotlist(examplePath("dune-supply"), { collection: "AW26", channels: "ecom,lookbook,instagram", products: "wool coat, parka", out: dir }, io);
    expect(code).toBe(0);
    expect(out[0]).toBe("Dune Supply · AW26: 52 frames across 12 deliverables.");
    expect(existsSync(join(dir, "shotlist-dune-supply-aw26.csv"))).toBe(true);
    expect(readFileSync(join(dir, "shotlist-dune-supply-aw26.md"), "utf8")).toContain("# Dune Supply: shot list");
  });

  it("defaults to all five channels and one placeholder product", () => {
    const { io, out } = capture();
    expect(runShotlist(examplePath("maison-ornek"), { out: dir }, io)).toBe(0);
    expect(out[0]).toMatch(/Maison Örnek: \d+ frames across 8 deliverables\./);
    expect(existsSync(join(dir, "shotlist-maison-ornek.csv"))).toBe(true);
    expect(readFileSync(join(dir, "shotlist-maison-ornek.csv"), "utf8")).toContain(",Product,");
  });

  it("can print the Markdown and creates the output folder", () => {
    const { io, out } = capture();
    const target = join(dir, "a", "b");
    expect(runShotlist(examplePath("dune-supply"), { channels: "banner", frames: "1", out: target, print: true }, io)).toBe(0);
    expect(existsSync(join(target, "shotlist-dune-supply.csv"))).toBe(true);
    expect(out.join("\n")).toContain("# Dune Supply: shot list");
  });

  it("prints warnings to stderr and still succeeds", () => {
    const { io, err } = capture();
    expect(runShotlist(examplePath("atelier-kadran"), { channels: "lookbook", out: dir }, io)).toBe(0);
    expect(err[0]).toMatch(/warning: lookbook: the brand has no casting or poses/);
  });

  it("reports bad input", () => {
    for (const [opts, pattern] of [
      [{ channels: "tiktok" }, /Unknown channel/],
      [{ frames: "0" }, /--frames/],
      [{ frames: "x" }, /--frames/],
      [{ products: " , " }, /--products/],
    ] as const) {
      const { io, err } = capture();
      expect(runShotlist(examplePath("dune-supply"), { ...opts, out: dir }, io)).toBe(1);
      expect(err.join(" ")).toMatch(pattern);
    }
  });

  it("reports a missing or invalid brand file", () => {
    const missing = capture();
    expect(runShotlist(join(dir, "nope.yaml"), { out: dir }, missing.io)).toBe(1);
    expect(missing.err[0]).toMatch(/Cannot read/);

    const bad = join(dir, "bad.yaml");
    writeFileSync(bad, "name: x\n");
    const invalid = capture();
    expect(runShotlist(bad, { out: dir }, invalid.io)).toBe(1);
    expect(invalid.err[0]).toMatch(/not valid.*lookforge validate/);
  });
});
