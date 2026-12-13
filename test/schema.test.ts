import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { parse } from "yaml";
import {
  findConflicts,
  parseBrandYaml,
  validateBrand,
  type Brand,
  type ParseResult,
} from "../src/schema/index.js";

const EXAMPLES = ["dune-supply", "maison-ornek", "atelier-kadran"] as const;

const exampleText = (name: string) =>
  readFileSync(new URL(`../examples/${name}/brand.yaml`, import.meta.url), "utf8");

/** A fresh, mutable copy of an example as a plain object. */
const raw = (name = "dune-supply"): Record<string, any> => parse(exampleText(name));

function ok(result: ParseResult): Extract<ParseResult, { ok: true }> {
  if (!result.ok) {
    throw new Error(`expected valid brand, got: ${JSON.stringify(result.issues)}`);
  }
  return result;
}

function issues(result: ParseResult) {
  if (result.ok) throw new Error("expected an invalid brand");
  return result.issues;
}

/** Validates a modified example and returns its conflicts. */
function conflictsFor(mutate: (b: Record<string, any>) => void, example = "dune-supply") {
  const data = raw(example);
  mutate(data);
  return ok(validateBrand(data)).conflicts;
}

describe("example brands", () => {
  it.each(EXAMPLES)("%s is valid and conflict-free", (name) => {
    const result = ok(parseBrandYaml(exampleText(name)));
    expect(result.conflicts).toEqual([]);
  });

  it("uses only fictional brand names", () => {
    const names = EXAMPLES.map((n) => ok(parseBrandYaml(exampleText(n))).brand.name);
    expect(names).toEqual(["Dune Supply", "Maison Örnek", "Atelier Kadran"]);
  });

  it("Atelier Kadran works without casting and poses", () => {
    const { brand } = ok(parseBrandYaml(exampleText("atelier-kadran")));
    expect(brand.casting).toBeUndefined();
    expect(brand.poses).toBeUndefined();
  });
});

describe("schema", () => {
  it("normalizes hex colors to upper-case #RRGGBB", () => {
    const data = raw();
    data.palette.colors[0].hex = "#b5541c";
    data.palette.colors[1].hex = "#abc";
    const { brand } = ok(validateBrand(data));
    expect(brand.palette.colors[0]?.hex).toBe("#B5541C");
    expect(brand.palette.colors[1]?.hex).toBe("#AABBCC");
  });

  it("applies defaults for optional lists and flags", () => {
    const data = raw("atelier-kadran");
    delete data.materials;
    delete data.do;
    delete data.dont;
    delete data.lighting.goldenHourOnly;
    delete data.palette.forbidden;
    const { brand } = ok(validateBrand(data));
    expect(brand.materials).toEqual([]);
    expect(brand.do).toEqual([]);
    expect(brand.dont).toEqual([]);
    expect(brand.lighting.goldenHourOnly).toBe(false);
    expect(brand.palette.forbidden).toEqual([]);
  });

  it("fills scoring defaults: equal weights, 85 and 60", () => {
    const data = raw();
    data.scoring = {};
    const { brand } = ok(validateBrand(data));
    expect(brand.scoring).toEqual({
      weights: { palette: 1, light: 1, framing: 1, resolution: 1, exposure: 1 },
      thresholds: { onBrand: 85, fix: 60 },
      forbiddenDeltaE: 20,
    });
  });

  it("lets brand.yaml set the forbidden color tolerance, within 1 to 50", () => {
    const data = raw();
    data.scoring = { forbiddenDeltaE: 12 };
    expect(ok(validateBrand(data)).brand.scoring?.forbiddenDeltaE).toBe(12);
    data.scoring = { forbiddenDeltaE: 0 };
    expect(issues(validateBrand(data)).map((i) => i.path)).toContain("scoring.forbiddenDeltaE");
  });

  it("lets brand.yaml change weights and thresholds", () => {
    const data = raw();
    data.scoring = { weights: { palette: 3 }, thresholds: { onBrand: 90, fix: 70 } };
    const { brand } = ok(validateBrand(data));
    expect(brand.scoring?.weights.palette).toBe(3);
    expect(brand.scoring?.weights.light).toBe(1);
    expect(brand.scoring?.thresholds).toEqual({ onBrand: 90, fix: 70 });
  });

  it("rejects a fix threshold that is not below onBrand", () => {
    const data = raw();
    data.scoring = { thresholds: { onBrand: 70, fix: 70 } };
    const found = issues(validateBrand(data));
    expect(found.map((i) => i.path)).toContain("scoring.thresholds.fix");
  });

  it("reports a missing required section by name", () => {
    const data = raw();
    delete data.lighting;
    const [issue] = issues(validateBrand(data));
    expect(issue?.path).toBe("lighting");
    expect(issue?.message).toMatch(/missing/i);
  });

  it("points at the exact path of a bad hex", () => {
    const data = raw();
    data.palette.colors[1].hex = "charcoal";
    const found = issues(validateBrand(data));
    expect(found).toHaveLength(1);
    expect(found[0]?.path).toBe("palette.colors[1].hex");
    expect(found[0]?.message).toContain("#B5541C");
  });

  it("rejects color usage above 100 percent", () => {
    const data = raw();
    data.palette.colors[0].usage = 80;
    const found = issues(validateBrand(data));
    expect(found.some((i) => /exceed 100/.test(i.message))).toBe(true);
  });

  it("requires a primary color", () => {
    const data = raw();
    for (const c of data.palette.colors) c.role = "secondary";
    const found = issues(validateBrand(data));
    expect(found.some((i) => /primary/.test(i.message))).toBe(true);
  });

  it("rejects the same hex used twice in the palette", () => {
    const data = raw();
    data.palette.colors[1].hex = data.palette.colors[0].hex;
    const found = issues(validateBrand(data));
    expect(found.map((i) => i.path)).toContain("palette.colors[1].hex");
  });

  it.each([2, 7])("rejects a mood of %i words", (count) => {
    const data = raw();
    data.mood = Array.from({ length: count }, (_, i) => `word${i}`);
    expect(issues(validateBrand(data)).map((i) => i.path)).toContain("mood");
  });

  it("accepts moods of 3 to 6 words", () => {
    for (const count of [3, 4, 5, 6]) {
      const data = raw();
      data.mood = Array.from({ length: count }, (_, i) => `word${i}`);
      expect(validateBrand(data).ok).toBe(true);
    }
  });

  it("only allows adult casting", () => {
    const data = raw();
    data.casting.ageRange = { min: 16, max: 25 };
    expect(issues(validateBrand(data)).map((i) => i.path)).toContain(
      "casting.ageRange.min",
    );
  });

  it("rejects an inverted age range", () => {
    const data = raw();
    data.casting.ageRange = { min: 40, max: 30 };
    expect(issues(validateBrand(data)).length).toBeGreaterThan(0);
  });

  it("rejects an unknown lighting direction", () => {
    const data = raw();
    data.lighting.direction = "sideways";
    const found = issues(validateBrand(data));
    expect(found[0]?.path).toBe("lighting.direction");
  });
});

describe("parseBrandYaml errors", () => {
  it("suggests the right field for a typo and gives the line", () => {
    const text = exampleText("dune-supply").replace(/^lighting:/m, "lightning:");
    const found = issues(parseBrandYaml(text));
    const typo = found.find((i) => i.path === "lightning");
    expect(typo?.message).toBe('Unknown field "lightning". Did you mean "lighting"?');
    expect(typo?.line).toBeGreaterThan(1);
    // The real section is now missing, and that is reported too.
    expect(found.some((i) => i.path === "lighting")).toBe(true);
  });

  it("suggests fields inside nested objects", () => {
    const text = exampleText("dune-supply").replace("temperatureK:", "temprature:");
    const found = issues(parseBrandYaml(text));
    const typo = found.find((i) => i.path === "lighting.temprature");
    expect(typo?.message).toContain('Did you mean "temperatureK"');
  });

  it("gives a line number for a bad value", () => {
    const text = exampleText("dune-supply").replace("hardness: hard", "hardness: rock");
    const found = issues(parseBrandYaml(text));
    const line = text.split("\n").findIndex((l) => l.includes("hardness: rock")) + 1;
    expect(found[0]?.path).toBe("lighting.hardness");
    expect(found[0]?.line).toBe(line);
  });

  it("reports YAML syntax errors with a line", () => {
    const found = issues(parseBrandYaml("name: Test\n  tagline: [unclosed\n"));
    expect(found.length).toBeGreaterThan(0);
    expect(found[0]?.line).toBeGreaterThanOrEqual(1);
  });

  it("reports duplicate keys", () => {
    const found = issues(parseBrandYaml("name: A\nname: B\n"));
    expect(found[0]?.message).toMatch(/unique/i);
  });

  it("falls back to the parent line for a missing nested field, and none for a missing section", () => {
    const text = exampleText("dune-supply");
    const noUsage = text.replace('hex: "#B5541C", role: primary, usage: 40', 'hex: "#B5541C", role: primary');
    const nested = issues(parseBrandYaml(noUsage)).find((i) => i.path === "palette.colors[0].usage");
    expect(nested?.line).toBe(noUsage.split("\n").findIndex((l) => l.includes("Rust")) + 1);

    const noLighting = text.replace(/^lighting:[\s\S]*?\n\n/m, "");
    const missing = issues(parseBrandYaml(noLighting)).find((i) => i.path === "lighting");
    expect(missing?.line).toBeUndefined();
  });

  it("reports an empty file", () => {
    expect(issues(parseBrandYaml("   \n"))[0]?.message).toMatch(/empty/i);
  });

  it("reports a file that is not a mapping", () => {
    expect(issues(parseBrandYaml("- a\n- b\n")).length).toBeGreaterThan(0);
  });
});

describe("conflicts", () => {
  const codes = (list: { code: string }[]) => list.map((c) => c.code);

  it("flags a soft-shadow rule under hard light", () => {
    const found = conflictsFor((b) => b.do.push("Keep soft shadows on the face"));
    expect(found).toHaveLength(1);
    expect(found[0]).toMatchObject({
      code: "lighting-vs-rule",
      severity: "warning",
      paths: ["lighting.hardness", "do[4]"],
    });
  });

  it("flags a hard-light rule under soft light", () => {
    const found = conflictsFor((b) => b.do.push("Use harsh midday sun"), "maison-ornek");
    expect(codes(found)).toEqual(["lighting-vs-rule"]);
  });

  it("checks composition rules and the shadows note too", () => {
    const found = conflictsFor((b) => {
      b.composition.rules.push("Diffused light wraps the subject");
      b.lighting.shadows = "soft shadows";
    });
    expect(found.map((c) => c.paths[1]).sort()).toEqual([
      "composition.rules[3]",
      "lighting.shadows",
    ]);
  });

  it("flags a dont that forbids the light the brand uses", () => {
    const found = conflictsFor((b) => b.dont.push("hard shadows"));
    expect(codes(found)).toEqual(["lighting-vs-dont"]);
  });

  it("does not flag a dont that agrees with the lighting", () => {
    expect(conflictsFor((b) => b.dont.push("soft shadows"))).toEqual([]);
  });

  it("does not judge text rules when hardness is medium", () => {
    const found = conflictsFor(
      (b) => b.do.push("Soft shadows and hard shadows both work"),
      "atelier-kadran",
    );
    expect(found).toEqual([]);
  });

  it("flags golden hour at a daylight temperature as an error", () => {
    const found = conflictsFor((b) => (b.lighting.temperatureK = 6500));
    expect(found).toHaveLength(1);
    expect(found[0]).toMatchObject({ code: "golden-hour-vs-temperature", severity: "error" });
  });

  it("flags a wide aperture with deep depth of field", () => {
    const found = conflictsFor((b) => (b.camera.depthOfField = "deep"));
    expect(found[0]).toMatchObject({ code: "aperture-vs-depth-of-field", severity: "error" });
  });

  it("flags a small aperture with shallow depth of field", () => {
    const found = conflictsFor((b) => {
      b.camera.aperture = 11;
      b.camera.depthOfField = "shallow";
    });
    expect(codes(found)).toEqual(["aperture-vs-depth-of-field"]);
  });

  it("flags the same rule in do and dont, ignoring case and spacing", () => {
    const found = conflictsFor((b) => b.do.push("  SMILING   to camera "));
    expect(found).toHaveLength(1);
    expect(found[0]).toMatchObject({ code: "do-vs-dont", severity: "error" });
  });

  it("flags a pose that is both allowed and avoided", () => {
    const found = conflictsFor((b) => b.poses.avoid.push("Hood up"));
    expect(codes(found)).toEqual(["poses-allowed-vs-avoid"]);
  });

  it("flags a forbidden color that is also in the palette", () => {
    const byHex = conflictsFor((b) => b.palette.forbidden.push({ name: "brick", hex: "#b5541c" }));
    expect(codes(byHex)).toEqual(["forbidden-vs-palette"]);
    const byName = conflictsFor((b) => b.palette.forbidden.push({ name: "RUST" }));
    expect(codes(byName)).toEqual(["forbidden-vs-palette"]);
  });

  it("is deterministic", () => {
    const { brand } = ok(parseBrandYaml(exampleText("dune-supply")));
    const withIssue: Brand = { ...brand, do: [...brand.do, "Soft shadows"] };
    expect(findConflicts(withIssue)).toEqual(findConflicts(withIssue));
  });
});
