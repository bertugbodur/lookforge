import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { buildProgram } from "../src/program.js";

const pkg = JSON.parse(
  readFileSync(new URL("../package.json", import.meta.url), "utf8"),
) as { version: string; license: string };

describe("cli skeleton", () => {
  it("is named lookforge", () => {
    expect(buildProgram().name()).toBe("lookforge");
  });

  it("reports the package.json version", () => {
    expect(buildProgram().version()).toBe(pkg.version);
  });
});

describe("repo hygiene", () => {
  const read = (p: string) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8");

  it("LICENSE carries the exact copyright line", () => {
    expect(read("LICENSE")).toContain("Copyright (c) 2026 Bertuğ Bodur (est)");
    expect(pkg.license).toBe("MIT");
  });

  it("gitignore keeps secrets and the handoff file out of git", () => {
    const lines = read(".gitignore").split(/\r?\n/);
    expect(lines).toContain(".env");
    expect(lines).toContain("LOOKFORGE-DEVIR.md");
    expect(lines).toContain("!.env.example");
  });

  it(".env.example holds no values", () => {
    const assigned = read(".env.example")
      .split(/\r?\n/)
      .filter((l) => l.trim() && !l.trim().startsWith("#"));
    expect(assigned.length).toBeGreaterThan(0);
    for (const line of assigned) {
      expect(line).toMatch(/^[A-Z_]+=$/);
    }
  });
});
