import type { Brand } from "./brand.js";

export type ConflictSeverity = "error" | "warning";

export interface Conflict {
  /** Stable machine-readable id. */
  code: string;
  /** error: the file contradicts itself. warning: probably contradictory (text heuristics). */
  severity: ConflictSeverity;
  message: string;
  /** Paths into brand.yaml the conflict involves. */
  paths: string[];
}

const SOFT_LIGHT = [
  /\bsoft(er)?\s+(shadows?|light(ing)?)\b/,
  /\bgentle\s+shadows?\b/,
  /\bdiffus(e|ed)\s+(shadows?|light(ing)?)\b/,
];

const HARD_LIGHT = [
  /\bhard(er)?\s+(shadows?|light(ing)?|sun(light)?)\b/,
  /\bharsh\b/,
  /\bcrisp\s+shadows?\b/,
];

const matches = (patterns: RegExp[], s: string): boolean =>
  patterns.some((re) => re.test(s.toLowerCase()));

const norm = (s: string): string => s.trim().toLowerCase().replace(/\s+/g, " ");

interface Located {
  path: string;
  value: string;
}

/**
 * Finds rules in a brand that contradict each other.
 * Pure and deterministic. Text checks are heuristics and report warnings;
 * structured checks report errors.
 */
export function findConflicts(brand: Brand): Conflict[] {
  const out: Conflict[] = [];

  // Rules that describe how light should look (never the "dont" list).
  const lightRules: Located[] = [
    ...brand.do.map((value, i) => ({ path: `do[${i}]`, value })),
    ...brand.composition.rules.map((value, i) => ({
      path: `composition.rules[${i}]`,
      value,
    })),
    ...(brand.lighting.shadows
      ? [{ path: "lighting.shadows", value: brand.lighting.shadows }]
      : []),
  ];

  const { hardness } = brand.lighting;

  if (hardness === "hard" || hardness === "soft") {
    const opposite = hardness === "hard" ? SOFT_LIGHT : HARD_LIGHT;
    for (const rule of lightRules) {
      if (matches(opposite, rule.value)) {
        out.push({
          code: "lighting-vs-rule",
          severity: "warning",
          message: `"${rule.value}" conflicts with ${hardness} light (lighting.hardness)`,
          paths: ["lighting.hardness", rule.path],
        });
      }
    }
    const same = hardness === "hard" ? HARD_LIGHT : SOFT_LIGHT;
    brand.dont.forEach((value, i) => {
      if (matches(same, value)) {
        out.push({
          code: "lighting-vs-dont",
          severity: "warning",
          message: `dont "${value}" forbids the ${hardness} light the brand uses (lighting.hardness)`,
          paths: ["lighting.hardness", `dont[${i}]`],
        });
      }
    });
  }

  if (brand.lighting.goldenHourOnly && brand.lighting.temperatureK > 5000) {
    out.push({
      code: "golden-hour-vs-temperature",
      severity: "error",
      message: `goldenHourOnly is on, but ${brand.lighting.temperatureK}K is daylight-cool; golden hour sits around 2500 to 4000K`,
      paths: ["lighting.goldenHourOnly", "lighting.temperatureK"],
    });
  }

  const { aperture, depthOfField } = brand.camera;
  if (depthOfField === "deep" && aperture <= 2.8) {
    out.push({
      code: "aperture-vs-depth-of-field",
      severity: "error",
      message: `f/${aperture} gives shallow depth of field, but depthOfField is "deep"`,
      paths: ["camera.aperture", "camera.depthOfField"],
    });
  }
  if (depthOfField === "shallow" && aperture >= 8) {
    out.push({
      code: "aperture-vs-depth-of-field",
      severity: "error",
      message: `f/${aperture} gives deep depth of field, but depthOfField is "shallow"`,
      paths: ["camera.aperture", "camera.depthOfField"],
    });
  }

  const dont = new Map(brand.dont.map((v, i) => [norm(v), i] as const));
  brand.do.forEach((value, i) => {
    const j = dont.get(norm(value));
    if (j !== undefined) {
      out.push({
        code: "do-vs-dont",
        severity: "error",
        message: `"${value}" is in both do and dont`,
        paths: [`do[${i}]`, `dont[${j}]`],
      });
    }
  });

  if (brand.poses) {
    const avoid = new Map(brand.poses.avoid.map((v, i) => [norm(v), i] as const));
    brand.poses.allowed.forEach((value, i) => {
      const j = avoid.get(norm(value));
      if (j !== undefined) {
        out.push({
          code: "poses-allowed-vs-avoid",
          severity: "error",
          message: `Pose "${value}" is both allowed and avoided`,
          paths: [`poses.allowed[${i}]`, `poses.avoid[${j}]`],
        });
      }
    });
  }

  brand.palette.forbidden.forEach((f, fi) => {
    brand.palette.colors.forEach((c, ci) => {
      const sameHex = f.hex !== undefined && f.hex === c.hex;
      const sameName = norm(f.name) === norm(c.name);
      if (sameHex || sameName) {
        out.push({
          code: "forbidden-vs-palette",
          severity: "error",
          message: `Forbidden color "${f.name}" is also in the palette as "${c.name}" (${c.hex})`,
          paths: [`palette.forbidden[${fi}]`, `palette.colors[${ci}]`],
        });
      }
    });
  });

  // Placeholders left by `lookforge extract`.
  for (const path of findPlaceholders(brand)) {
    out.push({
      code: "unfinished-placeholder",
      severity: "warning",
      message: `${path} still holds a TODO placeholder; replace it with your own value`,
      paths: [path],
    });
  }

  return out;
}

/** Paths of text values that start with "TODO" (what `lookforge extract` leaves for you to fill in). */
function findPlaceholders(value: unknown, path = ""): string[] {
  if (typeof value === "string") return /^TODO\b/.test(value) ? [path] : [];
  if (Array.isArray(value)) return value.flatMap((v, i) => findPlaceholders(v, `${path}[${i}]`));
  if (value && typeof value === "object") {
    return Object.entries(value).flatMap(([k, v]) => findPlaceholders(v, path ? `${path}.${k}` : k));
  }
  return [];
}
