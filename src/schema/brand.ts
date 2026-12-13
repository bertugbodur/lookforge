import { z } from "zod";

/**
 * brand.yaml schema (LOOKFORGE-DEVIR.md section 4).
 * Pure module: no Node APIs, so the web app can import it unchanged.
 */

const text = z.string().trim().min(1, "Must not be empty");

/** Accepts #RGB or #RRGGBB and normalizes to upper-case #RRGGBB. */
export function normalizeHex(value: string): string {
  const v = value.trim().toUpperCase();
  if (v.length === 4) {
    return `#${v[1]}${v[1]}${v[2]}${v[2]}${v[3]}${v[3]}`;
  }
  return v;
}

const hex = z
  .string()
  .trim()
  .regex(
    /^#([0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/,
    'Expected a hex color like "#B5541C"',
  )
  .transform(normalizeHex);

export const PALETTE_ROLES = ["primary", "secondary", "accent"] as const;

const paletteColor = z.strictObject({
  name: text,
  hex,
  role: z.enum(PALETTE_ROLES),
  /** Share of the frame this color should take, in percent. */
  usage: z.number().min(0).max(100),
});

const forbiddenColor = z.strictObject({
  name: text,
  hex: hex.optional(),
});

const palette = z
  .strictObject({
    colors: z.array(paletteColor).min(1, "Add at least one color"),
    forbidden: z.array(forbiddenColor).default([]),
  })
  .superRefine((p, ctx) => {
    if (!p.colors.some((c) => c.role === "primary")) {
      ctx.addIssue({
        code: "custom",
        path: ["colors"],
        message: 'At least one color needs role "primary"',
      });
    }
    const total = p.colors.reduce((sum, c) => sum + c.usage, 0);
    if (total > 100.0001) {
      ctx.addIssue({
        code: "custom",
        path: ["colors"],
        message: `Color usage adds up to ${round(total)}%, but cannot exceed 100%`,
      });
    }
    const seen = new Map<string, number>();
    p.colors.forEach((c, i) => {
      const first = seen.get(c.hex);
      if (first !== undefined) {
        ctx.addIssue({
          code: "custom",
          path: ["colors", i, "hex"],
          message: `Same color as colors[${first}] (${c.hex})`,
        });
      } else {
        seen.set(c.hex, i);
      }
    });
  });

export const LIGHT_DIRECTIONS = ["front", "side", "low-side", "top", "back"] as const;
export const LIGHT_HARDNESS = ["soft", "medium", "hard"] as const;

const lighting = z.strictObject({
  direction: z.enum(LIGHT_DIRECTIONS),
  hardness: z.enum(LIGHT_HARDNESS),
  /** Color temperature in Kelvin. */
  temperatureK: z.number().int().min(1000).max(12000),
  /** Shadow character, free text (for example "long, defined"). */
  shadows: text.optional(),
  goldenHourOnly: z.boolean().default(false),
});

export const DEPTH_OF_FIELD = ["shallow", "medium", "deep"] as const;
export const CAMERA_ANGLES = ["eye-level", "low", "high", "overhead"] as const;
export const CAMERA_LOOKS = ["film", "digital"] as const;

const camera = z.strictObject({
  focalLengthMm: z.number().min(8).max(800),
  /** f-number, for example 2.8 for f/2.8. */
  aperture: z.number().min(0.95).max(32),
  depthOfField: z.enum(DEPTH_OF_FIELD).optional(),
  angle: z.enum(CAMERA_ANGLES),
  look: z.enum(CAMERA_LOOKS),
});

const composition = z.strictObject({
  rules: z.array(text).default([]),
  negativeSpace: z.enum(["none", "some", "generous"]).optional(),
  productPlacement: text.optional(),
});

const material = z.strictObject({
  name: text,
  look: text,
});

const casting = z.strictObject({
  /** Adult models only. */
  ageRange: z
    .strictObject({
      min: z.number().int().min(18),
      max: z.number().int().max(100),
    })
    .refine((r) => r.min <= r.max, "min must not be greater than max")
    .optional(),
  expression: text.optional(),
  posture: text.optional(),
  hairMakeup: text.optional(),
});

const poses = z.strictObject({
  allowed: z.array(text).default([]),
  avoid: z.array(text).default([]),
});

const scoring = z
  .strictObject({
    weights: z
      .strictObject({
        palette: z.number().positive().default(1),
        light: z.number().positive().default(1),
        framing: z.number().positive().default(1),
        resolution: z.number().positive().default(1),
        exposure: z.number().positive().default(1),
      })
      .prefault({}),
    /**
     * How close a color in a render has to be to a forbidden color to count as it,
     * as CIEDE2000 delta E. 20 catches a lighter or duller version of the same hue.
     */
    forbiddenDeltaE: z.number().min(1).max(50).default(20),
    thresholds: z
      .strictObject({
        /** Score at or above this is "on brand". */
        onBrand: z.number().min(0).max(100).default(85),
        /** Score at or above this (and below onBrand) is "fix"; below is "off". */
        fix: z.number().min(0).max(100).default(60),
      })
      .prefault({}),
  })
  .refine((s) => s.thresholds.fix < s.thresholds.onBrand, {
    path: ["thresholds", "fix"],
    message: "fix threshold must be lower than the onBrand threshold",
  });

export const brandSchema = z.strictObject({
  name: text,
  tagline: text,
  /** For example luxury, premium, streetwear, accessories. Free text. */
  segment: text,
  palette,
  lighting,
  camera,
  composition,
  materials: z.array(material).default([]),
  casting: casting.optional(),
  poses: poses.optional(),
  backgrounds: z.array(text).min(1, "Add at least one background"),
  /** Three to six words describing the feel. */
  mood: z
    .array(text)
    .min(3, "Use 3 to 6 mood words")
    .max(6, "Use 3 to 6 mood words"),
  do: z.array(text).default([]),
  dont: z.array(text).default([]),
  /** Paths to the user's own reference images. */
  references: z.array(text).optional(),
  scoring: scoring.optional(),
});

export type Brand = z.output<typeof brandSchema>;
export type BrandInput = z.input<typeof brandSchema>;
export type PaletteColor = Brand["palette"]["colors"][number];

function round(n: number): number {
  return Math.round(n * 100) / 100;
}
