import { copyFileSync, existsSync, mkdirSync } from "node:fs";
import { dirname } from "node:path";
import type { Io } from "./io.js";

export const TEMPLATES = ["dune-supply", "maison-ornek", "atelier-kadran"] as const;
export type Template = (typeof TEMPLATES)[number];

export interface InitOptions {
  /** Which example brand to start from. */
  template?: string;
  /** Where to write the file. */
  out?: string;
  /** Overwrite an existing file. */
  force?: boolean;
}

/** Writes a starter brand.yaml from one of the bundled examples. Returns the exit code. */
export function runInit(options: InitOptions, io: Io): number {
  const template = options.template ?? "dune-supply";
  const out = options.out ?? "brand.yaml";

  if (!isTemplate(template)) {
    io.err(`Unknown template "${template}". Choose one of: ${TEMPLATES.join(", ")}.`);
    return 1;
  }
  if (existsSync(out) && !options.force) {
    io.err(`${out} already exists. Use --force to overwrite it, or --out to pick another path.`);
    return 1;
  }

  const source = new URL(`../../examples/${template}/brand.yaml`, import.meta.url);
  try {
    mkdirSync(dirname(out), { recursive: true });
    copyFileSync(source, out);
  } catch (error) {
    io.err(`Could not write ${out}: ${error instanceof Error ? error.message : String(error)}`);
    return 1;
  }

  io.out(`Created ${out} from the ${template} example.`);
  io.out(`Edit it, then run: lookforge validate ${out}`);
  return 0;
}

function isTemplate(value: string): value is Template {
  return (TEMPLATES as readonly string[]).includes(value);
}
