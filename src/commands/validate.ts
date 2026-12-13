import { readFileSync } from "node:fs";
import { basename } from "node:path";
import {
  formatConflict,
  formatIssue,
  parseBrandYaml,
  type ParseResult,
} from "../schema/index.js";
import type { Io } from "./io.js";

export interface ValidateOptions {
  /** Treat conflict warnings as failures too. */
  strict?: boolean;
  /** Print a JSON report instead of text. */
  json?: boolean;
}

/** Validates a brand file. Returns the process exit code. */
export function runValidate(file: string, options: ValidateOptions, io: Io): number {
  let source: string;
  try {
    source = readFileSync(file, "utf8");
  } catch {
    io.err(`Cannot read ${file}. Check the path.`);
    return 1;
  }

  const result = parseBrandYaml(source);
  const code = exitCode(result, options.strict === true);
  const name = basename(file);

  if (options.json) {
    io.out(JSON.stringify(toReport(file, result, code === 0), null, 2));
    return code;
  }

  if (!result.ok) {
    io.err(`${name}: ${plural(result.issues.length, "problem")}`);
    for (const issue of result.issues) io.err(`  error     ${formatIssue(issue)}`);
    return code;
  }

  const { brand, conflicts } = result;
  const summary = `${brand.name} (${brand.segment}), ${plural(brand.palette.colors.length, "color")}`;
  if (conflicts.length === 0) {
    io.out(`${name}: valid. ${summary}, no conflicts.`);
    return 0;
  }

  const sink = code === 0 ? io.out : io.err;
  sink(
    `${name}: ${code === 0 ? "valid with warnings" : "conflicts found"}. ${summary}, ${plural(conflicts.length, "conflict")}.`,
  );
  for (const c of conflicts) {
    sink(`  ${c.severity.padEnd(9)} ${formatConflict(c)}`);
  }
  return code;
}

function exitCode(result: ParseResult, strict: boolean): number {
  if (!result.ok) return 1;
  const failing = result.conflicts.some(
    (c) => c.severity === "error" || strict,
  );
  return failing ? 1 : 0;
}

function toReport(file: string, result: ParseResult, passed: boolean) {
  if (!result.ok) {
    return { file, valid: false, issues: result.issues, conflicts: [] };
  }
  return { file, valid: passed, issues: [], conflicts: result.conflicts };
}

function plural(n: number, word: string): string {
  return `${n} ${word}${n === 1 ? "" : "s"}`;
}
