import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";

/** Parses KEY=VALUE lines. Supports comments, quotes and `export `. Never throws. */
export function parseDotenv(text: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const rawLine of text.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith("#")) continue;
    const m = /^(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)$/.exec(line);
    if (!m || m[1] === undefined) continue;
    let value = (m[2] ?? "").trim();
    const quote = value[0];
    if ((quote === '"' || quote === "'") && value.endsWith(quote) && value.length >= 2) {
      value = value.slice(1, -1);
    } else {
      value = value.replace(/\s+#.*$/, "");
    }
    out[m[1]] = value;
  }
  return out;
}

/**
 * Returns the process environment merged with ./.env. Variables already set in
 * the environment win over the file. Nothing is written back to process.env.
 */
export function loadEnv(
  cwd: string = process.cwd(),
  base: Record<string, string | undefined> = process.env,
): Record<string, string | undefined> {
  const file = join(cwd, ".env");
  if (!existsSync(file)) return { ...base };
  let parsed: Record<string, string> = {};
  try {
    parsed = parseDotenv(readFileSync(file, "utf8"));
  } catch {
    return { ...base };
  }
  const merged: Record<string, string | undefined> = { ...parsed };
  for (const [k, v] of Object.entries(base)) {
    if (v !== undefined && v !== "") merged[k] = v;
  }
  return merged;
}
