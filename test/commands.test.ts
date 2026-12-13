import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { TEMPLATES, runInit } from "../src/commands/init.js";
import type { Io } from "../src/commands/io.js";
import { runValidate } from "../src/commands/validate.js";
import { buildProgram } from "../src/program.js";

const example = (name: string) => new URL(`../examples/${name}/brand.yaml`, import.meta.url);
const exampleText = (name: string) => readFileSync(example(name), "utf8");

function capture() {
  const out: string[] = [];
  const err: string[] = [];
  const io: Io = { out: (l) => out.push(l), err: (l) => err.push(l) };
  return { io, out, err };
}

let dir: string;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "lookforge-test-"));
});
afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
});

function write(name: string, text: string): string {
  const path = join(dir, name);
  writeFileSync(path, text);
  return path;
}

describe("validate", () => {
  it.each(TEMPLATES)("passes the %s example", (name) => {
    const { io, out, err } = capture();
    expect(runValidate(fileURLToPathSafe(example(name)), {}, io)).toBe(0);
    expect(out.join("\n")).toMatch(/valid\./);
    expect(err).toEqual([]);
  });

  it("fails on a missing file with a clear message", () => {
    const { io, err } = capture();
    expect(runValidate(join(dir, "nope.yaml"), {}, io)).toBe(1);
    expect(err[0]).toMatch(/Cannot read/);
  });

  it("fails on schema problems and prints path and line", () => {
    const text = exampleText("dune-supply").replace("hardness: hard", "hardness: rock");
    const file = write("brand.yaml", text);
    const { io, err } = capture();
    expect(runValidate(file, {}, io)).toBe(1);
    expect(err[0]).toBe("brand.yaml: 1 problem");
    expect(err[1]).toMatch(/lighting\.hardness \(line \d+\)/);
  });

  it("fails on a conflict error", () => {
    const text = exampleText("dune-supply").replace("temperatureK: 3200", "temperatureK: 6500");
    const { io, err } = capture();
    expect(runValidate(write("brand.yaml", text), {}, io)).toBe(1);
    expect(err.join("\n")).toMatch(/golden/i);
  });

  it("passes a conflict warning, but fails it with --strict", () => {
    const text = exampleText("dune-supply").replace(
      "  - Let shadows run long",
      "  - Let shadows run long\n  - Keep soft shadows on faces",
    );
    const file = write("brand.yaml", text);

    const relaxed = capture();
    expect(runValidate(file, {}, relaxed.io)).toBe(0);
    expect(relaxed.out.join("\n")).toMatch(/valid with warnings/);
    expect(relaxed.out.join("\n")).toMatch(/warning/);

    const strict = capture();
    expect(runValidate(file, { strict: true }, strict.io)).toBe(1);
    expect(strict.err.join("\n")).toMatch(/conflicts found/);
  });

  it("prints a parseable JSON report", () => {
    const { io, out } = capture();
    const code = runValidate(fileURLToPathSafe(example("dune-supply")), { json: true }, io);
    const report = JSON.parse(out.join("\n"));
    expect(code).toBe(0);
    expect(report).toMatchObject({ valid: true, issues: [], conflicts: [] });
  });

  it("JSON report lists issues for an invalid file", () => {
    const file = write("brand.yaml", "name: Only a name\n");
    const { io, out } = capture();
    expect(runValidate(file, { json: true }, io)).toBe(1);
    const report = JSON.parse(out.join("\n"));
    expect(report.valid).toBe(false);
    expect(report.issues.length).toBeGreaterThan(0);
  });
});

describe("init", () => {
  it("writes the default example and the result validates", () => {
    const out = join(dir, "brand.yaml");
    const { io } = capture();
    expect(runInit({ out }, io)).toBe(0);
    expect(readFileSync(out, "utf8")).toBe(exampleText("dune-supply"));
    expect(runValidate(out, {}, capture().io)).toBe(0);
  });

  it.each(TEMPLATES)("copies the %s template", (template) => {
    const out = join(dir, `${template}.yaml`);
    expect(runInit({ template, out }, capture().io)).toBe(0);
    expect(readFileSync(out, "utf8")).toBe(exampleText(template));
  });

  it("refuses to overwrite without --force", () => {
    const out = write("brand.yaml", "keep me");
    const { io, err } = capture();
    expect(runInit({ out }, io)).toBe(1);
    expect(err[0]).toMatch(/already exists/);
    expect(readFileSync(out, "utf8")).toBe("keep me");
  });

  it("overwrites with --force", () => {
    const out = write("brand.yaml", "replace me");
    expect(runInit({ out, force: true }, capture().io)).toBe(0);
    expect(readFileSync(out, "utf8")).toBe(exampleText("dune-supply"));
  });

  it("rejects unknown templates, including path tricks", () => {
    for (const template of ["nope", "../package.json", "dune-supply/../x"]) {
      const out = join(dir, "x.yaml");
      const { io, err } = capture();
      expect(runInit({ template, out }, io)).toBe(1);
      expect(err[0]).toMatch(/Unknown template/);
      expect(existsSync(out)).toBe(false);
    }
  });

  it("creates missing folders for --out", () => {
    const out = join(dir, "a", "b", "brand.yaml");
    expect(runInit({ out }, capture().io)).toBe(0);
    expect(existsSync(out)).toBe(true);
  });
});

describe("program", () => {
  it("registers init and validate", () => {
    const names = buildProgram().commands.map((c) => c.name());
    expect(names).toEqual(expect.arrayContaining(["init", "validate"]));
  });

  it("runs validate end to end through commander", async () => {
    const { io, out } = capture();
    const previous = process.exitCode;
    await buildProgram(io).parseAsync([
      "node",
      "lookforge",
      "validate",
      fileURLToPathSafe(example("maison-ornek")),
    ]);
    expect(process.exitCode).toBe(0);
    expect(out.join("\n")).toMatch(/Maison Örnek/);
    process.exitCode = previous;
  });

  it("sets a failing exit code through commander", async () => {
    const { io } = capture();
    const previous = process.exitCode;
    await buildProgram(io).parseAsync(["node", "lookforge", "validate", join(dir, "missing.yaml")]);
    expect(process.exitCode).toBe(1);
    process.exitCode = previous;
  });
});

function fileURLToPathSafe(url: URL): string {
  // Avoid a node:url import just for one call; decode the path portion.
  const p = decodeURIComponent(url.pathname);
  return /^\/[A-Za-z]:/.test(p) ? p.slice(1) : p;
}
