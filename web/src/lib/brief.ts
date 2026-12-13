/**
 * Turns one line such as "Lookbook for the oversized hoodie, 6 frames, desert at dusk"
 * into the pieces the prompt builder needs. Plain pattern matching, no AI model.
 */

export interface ParsedBrief {
  product?: string;
  frames?: number;
  /** Free text kept as the setting of every frame (or given to a planning model). */
  request?: string;
  /** A channel id found in the text, for example "lookbook". */
  channel?: string;
}

const CHANNEL_WORDS: [RegExp, string][] = [
  [/\blook\s?books?\b/i, "lookbook"],
  [/\b(e-?commerce|ecom|packshots?|product page)\b/i, "ecom"],
  [/\bcampaigns?\b/i, "campaign"],
  [/\b(instagram|stories|story|reels?)\b/i, "instagram"],
  [/\bbanners?\b/i, "banner"],
];

const FRAMES = /\b(\d{1,2})\s*(?:frames?|shots?)\b/i;
const PRODUCT = /\bfor\s+(?:the|a|an|my|our|this)?\s*([^,;.\n]+)/i;

const isChannelWordOnly = (clause: string): boolean =>
  CHANNEL_WORDS.some(([re]) => {
    const m = re.exec(clause);
    return m !== null && m[0].length === clause.trim().length;
  });

export function parseBrief(text: string): ParsedBrief {
  const out: ParsedBrief = {};
  let rest = text.trim();
  if (!rest) return out;

  const frames = FRAMES.exec(rest);
  if (frames?.[1]) {
    out.frames = Number(frames[1]);
    rest = rest.replace(FRAMES, "");
  }

  for (const [re, id] of CHANNEL_WORDS) {
    if (re.test(rest)) {
      out.channel = id;
      break;
    }
  }

  const clauses = rest
    .split(/[,;\n]+/)
    .map((s) => s.trim())
    .filter(Boolean);

  const withFor = clauses.findIndex((c) => PRODUCT.test(c));
  let productIndex = -1;
  if (withFor >= 0) {
    const m = PRODUCT.exec(clauses[withFor] ?? "");
    if (m?.[1]) out.product = m[1].trim();
    productIndex = withFor;
  } else {
    productIndex = clauses.findIndex((c) => !isChannelWordOnly(c));
    if (productIndex >= 0) out.product = clauses[productIndex];
  }

  const request = clauses.filter((c, i) => i !== productIndex && !isChannelWordOnly(c)).join(", ");
  if (request) out.request = request;
  return out;
}
