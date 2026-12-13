import { ADAPTERS } from "../adapters/index.js";
import type { PromptPack } from "./pack.js";

const pad = (n: number) => String(n).padStart(2, "0");

function fence(text: string): string {
  return ["```text", text, "```"].join("\n");
}

function paramsLine(params: Record<string, string | number>): string {
  return Object.entries(params)
    .map(([k, v]) => `${k}: ${v}`)
    .join(" · ");
}

/** Renders a prompt pack as Markdown for people to read and copy from. */
export function renderMarkdown(pack: PromptPack): string {
  const out: string[] = [];
  out.push(`# ${pack.brand.name}: prompt pack`);
  out.push("");
  out.push(`- Product: ${pack.product}`);
  if (pack.request) out.push(`- Request: ${pack.request}`);
  out.push(`- Image models: ${pack.models.map((m) => ADAPTERS[m].label).join(", ")}`);
  out.push(
    `- Frames planned by: ${
      pack.planner.kind === "model"
        ? `${pack.planner.provider}:${pack.planner.model}`
        : "built-in templates (no model connected)"
    }`,
  );
  if (pack.warnings.length) {
    out.push("");
    out.push("## Warnings");
    for (const w of pack.warnings) out.push(`- ${w}`);
  }

  for (const variant of pack.variants) {
    out.push("");
    out.push(`## ${variant.label} (${variant.ratio})`);
    for (const shot of variant.shots) {
      out.push("");
      out.push(`### ${pad(shot.index)} ${shot.title}`);
      out.push("");
      out.push(`${shot.scene}${shot.setting ? `, ${shot.setting}` : ""}`);
      for (const p of variant.prompts.filter((x) => x.shot === shot.index)) {
        out.push("");
        out.push(`**${ADAPTERS[p.model].label}**`);
        out.push("");
        out.push(fence(p.prompt));
        if (p.negative) out.push(`Negative (already in the prompt above): ${p.negative}`);
        out.push(`Parameters: ${paramsLine(p.params)}`);
        if (p.edit) {
          out.push("");
          out.push("Edit instruction (for fixing an existing render):");
          out.push("");
          out.push(fence(p.edit));
        }
        for (const note of p.notes) out.push(`> ${note}`);
      }
    }
  }
  out.push("");
  return out.join("\n");
}

export function renderJson(pack: PromptPack): string {
  return `${JSON.stringify(pack, null, 2)}\n`;
}
