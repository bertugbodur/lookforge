import { LineCounter, parseDocument } from "yaml";
import type { z } from "zod";
import { brandSchema, type Brand } from "./brand.js";
import { findConflicts, type Conflict } from "./conflicts.js";

/** One problem in a brand file, in a form that is readable without knowing zod. */
export interface BrandIssue {
  /** Dotted path such as palette.colors[1].hex. Empty for whole-file problems. */
  path: string;
  message: string;
  line?: number;
  column?: number;
}

export type ParseResult =
  | { ok: true; brand: Brand; conflicts: Conflict[] }
  | { ok: false; issues: BrandIssue[] };

/** Returns line and column (1-based) for a path in the source, if known. */
type Locate = (path: PropertyKey[]) => { line: number; column: number } | undefined;

/** Parses brand.yaml text. Pure: callers read the file themselves. */
export function parseBrandYaml(source: string): ParseResult {
  const lineCounter = new LineCounter();
  const doc = parseDocument(source, { lineCounter, prettyErrors: false });

  if (doc.errors.length > 0) {
    return {
      ok: false,
      issues: doc.errors.map((e) => {
        const pos = lineCounter.linePos(e.pos[0]);
        return {
          path: "",
          message: firstLine(e.message),
          line: pos.line,
          column: pos.col,
        };
      }),
    };
  }

  const data: unknown = doc.toJS();
  if (data === null || data === undefined) {
    return { ok: false, issues: [{ path: "", message: "The file is empty" }] };
  }

  const locate: Locate = (path) => {
    // Stop before the root: a line for "the whole file" would be misleading.
    for (let n = path.length; n >= 1; n--) {
      const node = doc.getIn(path.slice(0, n) as (string | number)[], true) as
        | { range?: [number, number, number] | null }
        | undefined;
      if (node?.range) {
        const pos = lineCounter.linePos(node.range[0]);
        return { line: pos.line, column: pos.col };
      }
    }
    return undefined;
  };

  return validateBrand(data, locate);
}

/** Validates an already-parsed object (for example JSON from the web app). */
export function validateBrand(data: unknown, locate?: Locate): ParseResult {
  const result = brandSchema.safeParse(data);
  if (!result.success) {
    return {
      ok: false,
      issues: result.error.issues.flatMap((issue) => toIssues(issue, locate)),
    };
  }
  return { ok: true, brand: result.data, conflicts: findConflicts(result.data) };
}

export function formatIssue(issue: BrandIssue): string {
  const where = issue.path || "(file)";
  const at = issue.line !== undefined ? ` (line ${issue.line})` : "";
  return `${where}${at}: ${issue.message}`;
}

export function formatConflict(conflict: Conflict): string {
  return `${conflict.paths.join(" vs ")}: ${conflict.message}`;
}

function toIssues(issue: z.core.$ZodIssue, locate?: Locate): BrandIssue[] {
  const base = issue.path;

  if (issue.code === "unrecognized_keys") {
    const known = objectKeysAt(base);
    return issue.keys.map((key) => {
      const guess = known ? closest(key, known) : undefined;
      const path = [...base, key];
      return withLocation(
        {
          path: formatPath(path),
          message:
            `Unknown field "${key}"` + (guess ? `. Did you mean "${guess}"?` : ""),
        },
        path,
        locate,
      );
    });
  }

  let message = issue.message;
  if (issue.code === "invalid_type" && /received undefined$/.test(message)) {
    message = `Required field is missing (expected ${issue.expected})`;
  }
  return [withLocation({ path: formatPath(base), message }, base, locate)];
}

function withLocation(
  issue: BrandIssue,
  path: PropertyKey[],
  locate?: Locate,
): BrandIssue {
  const at = locate?.(path);
  return at ? { ...issue, line: at.line, column: at.column } : issue;
}

function formatPath(path: readonly PropertyKey[]): string {
  let out = "";
  for (const seg of path) {
    if (typeof seg === "number") out += `[${seg}]`;
    else out += out ? `.${String(seg)}` : String(seg);
  }
  return out;
}

function firstLine(s: string): string {
  return s.split("\n")[0] ?? s;
}

// --- unknown-key suggestions -------------------------------------------------

interface SchemaNode {
  _zod: {
    def: {
      type: string;
      innerType?: SchemaNode;
      in?: SchemaNode;
      element?: SchemaNode;
      shape?: Record<string, SchemaNode>;
    };
  };
}

function unwrap(node: SchemaNode | undefined): SchemaNode | undefined {
  let current = node;
  for (let i = 0; current && i < 10; i++) {
    const def = current._zod.def;
    if (def.innerType) current = def.innerType;
    else if (def.type === "pipe" && def.in) current = def.in;
    else return current;
  }
  return current;
}

/** Names of the fields the schema allows at the given path, if it is an object. */
function objectKeysAt(path: readonly PropertyKey[]): string[] | undefined {
  let node: SchemaNode | undefined = brandSchema as unknown as SchemaNode;
  for (const seg of path) {
    node = unwrap(node);
    const def = node?._zod.def;
    if (!def) return undefined;
    if (def.type === "object" && typeof seg === "string") node = def.shape?.[seg];
    else if (def.type === "array") node = def.element;
    else return undefined;
  }
  const shape = unwrap(node)?._zod.def.shape;
  return shape ? Object.keys(shape) : undefined;
}

function closest(word: string, candidates: string[]): string | undefined {
  let best: string | undefined;
  let bestDistance = Infinity;
  for (const c of candidates) {
    const d = distance(word.toLowerCase(), c.toLowerCase());
    if (d < bestDistance) {
      best = c;
      bestDistance = d;
    }
  }
  const limit = word.length > 6 ? 3 : 2;
  return bestDistance <= limit ? best : undefined;
}

function distance(a: string, b: string): number {
  let prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const row = [i];
    for (let j = 1; j <= b.length; j++) {
      row[j] = Math.min(
        (prev[j] ?? 0) + 1,
        (row[j - 1] ?? 0) + 1,
        (prev[j - 1] ?? 0) + (a[i - 1] === b[j - 1] ? 0 : 1),
      );
    }
    prev = row;
  }
  return prev[b.length] ?? 0;
}
