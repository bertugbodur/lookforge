/**
 * Everything here depends on a specific model version and changes often.
 * It lives in one file on purpose (LOOKFORGE-DEVIR.md section 5).
 *
 * Verified against the official docs on 2026-12-13 unless marked otherwise.
 * Re-check these before each release.
 */

export const CONSTANTS_VERIFIED_ON = "2026-12-13";

export const MIDJOURNEY = {
  /**
   * Version flag. Confirmed 2026-12-13: the Version page says V9 is the current default and
   * that a version is chosen with "--v <number>" (or "--version"), so "--v 9" is correct.
   * The pages answer our fetcher with HTTP 403, so this was read from the docs' search excerpts.
   */
  versionFlag: "--v 9",
  /**
   * Raw mode flag. Confirmed 2026-12-13: the Version page's feature chart ticks Raw for
   * V7, V8.1/V8.2 and V9, and the Raw page gives "--raw". ("--style raw" is the V5/V6 form.)
   */
  rawFlag: "--raw",
  /** Prompts longer than this are auto-shortened by V8.x (V9 allows 4096). */
  softPromptLimit: 1024,
  /** --ar takes whole numbers; V9 maximum is 14:1. */
  maxRatio: 14,
  sources: [
    "https://docs.midjourney.com/hc/en-us/articles/32199405667853-Version",
    "https://docs.midjourney.com/hc/en-us/articles/32859204029709-Parameter-List",
    "https://docs.midjourney.com/hc/en-us/articles/32173351982093-No",
    "https://docs.midjourney.com/hc/en-us/articles/31894244298125-Aspect-Ratio",
  ],
} as const;

export const FLUX = {
  /** Current flagship endpoint id (api.bfl.ai/v1/<id>). */
  model: "flux-3.1-image",
  /** aspect_ratio values the FLUX 3.1 Image API accepts. */
  aspectRatios: [
    "21:9", "2:1", "16:9", "3:2", "7:5", "4:3", "5:4", "1:1",
    "4:5", "3:4", "5:7", "2:3", "9:16", "1:2", "9:21",
  ],
  /** FLUX 3.1 Image has no negative_prompt field. */
  supportsNegativePrompt: false,
  sources: [
    "https://docs.bfl.ml/flux_3_1/flux31_image_overview.md",
    "https://docs.bfl.ml/api-reference/utility/generate-an-image-with-flux-3-1.md",
    "https://docs.bfl.ml/guides/prompting_unified_technical.md",
  ],
} as const;

export const GEMINI_IMAGE = {
  /** Default image model id. Others: gemini-3.1-flash-image, gemini-3-pro-image. */
  model: "gemini-nano-banana-3",
  /** imageConfig.aspectRatio values every current Gemini image model accepts. */
  aspectRatios: ["1:1", "2:3", "3:2", "3:4", "4:3", "4:5", "5:4", "9:16", "16:9", "21:9"],
  /** imageConfig.imageSize values. The K must be upper-case. */
  imageSizes: ["1K", "2K", "4K"],
  /** There is no negative prompt parameter; the docs advise rephrasing as positives. */
  supportsNegativePrompt: false,
  sources: [
    "https://ai.google.dev/gemini-api/docs/image-generation",
    "https://aistudio.google.com/docs/models",
  ],
} as const;

export const GPT_IMAGE = {
  /** Default image model id. Others: gpt-image-2.6-flare (faster), gpt-image-2.5-sunburst. */
  model: "gpt-image-2.6-sunburst",
  quality: "high",
  /** Custom sizes: both sides multiples of 16, each at most 3840, ratio within 3:1, 655,360 to 8,294,400 pixels. */
  sizeStep: 16,
  maxEdge: 3840,
  minPixels: 655_360,
  maxPixels: 8_294_400,
  maxLongToShort: 3,
  /** No negative prompt parameter is documented. */
  supportsNegativePrompt: false,
  sources: [
    "https://developers.openai.com/api/docs/guides/image-generation",
    "https://developers.openai.com/api/docs/models",
  ],
} as const;
