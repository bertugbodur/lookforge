/**
 * Channel presets (LOOKFORGE-DEVIR.md section 6).
 * A channel groups variants; a variant is one concrete deliverable with a
 * fixed ratio. Ratios and minimum sizes are lookforge defaults, not platform law.
 * Pure module.
 */

export type Framing = "wide" | "full" | "medium" | "close" | "detail" | "flat";

export interface ShotTemplate {
  title: string;
  framing: Framing;
  /** What the frame shows when a model is in it. */
  modelAction: string;
  /** What the frame shows when only the product is in it. */
  productAction: string;
}

export interface ChannelVariant {
  /** Full id, for example "instagram/story". Single-variant channels use the channel id. */
  id: string;
  channel: string;
  label: string;
  /** Aspect ratio as "w:h". */
  ratio: string;
  /** Smallest acceptable long edge in pixels (used by checks). */
  minLongEdge: number;
  /** Plain backdrop (packshots) instead of the brand's locations. */
  plainBackground?: boolean;
  /** The variant normally shows a person wearing the product. */
  showsModel: boolean;
  /** Empty space to keep for text, if any. */
  copySpace?: string;
  shots: ShotTemplate[];
}

export interface Channel {
  id: string;
  label: string;
  variants: ChannelVariant[];
}

export function parseRatio(ratio: string): { w: number; h: number } {
  const m = /^(\d+(?:\.\d+)?):(\d+(?:\.\d+)?)$/.exec(ratio);
  if (!m) throw new Error(`Invalid ratio "${ratio}". Use w:h, for example 4:5.`);
  return { w: Number(m[1]), h: Number(m[2]) };
}

export function ratioValue(ratio: string): number {
  const { w, h } = parseRatio(ratio);
  return w / h;
}

const shot = (
  title: string,
  framing: Framing,
  modelAction: string,
  productAction: string,
): ShotTemplate => ({ title, framing, modelAction, productAction });

export const CHANNELS: Channel[] = [
  {
    id: "ecom",
    label: "E-commerce",
    variants: [
      {
        id: "ecom/packshot",
        channel: "ecom",
        label: "E-commerce packshot",
        ratio: "1:1",
        minLongEdge: 2000,
        plainBackground: true,
        showsModel: false,
        shots: [
          shot("Front", "full", "", "centered, front-on, fully visible"),
          shot("Back", "full", "", "centered, seen from the back"),
          shot("Three-quarter", "full", "", "turned three-quarters to camera"),
          shot("Material detail", "detail", "", "close on the main material and its texture"),
          shot("Construction detail", "detail", "", "close on a seam, hem, closure or hardware"),
          shot("Flat lay", "flat", "", "laid flat, shot from directly above"),
        ],
      },
      {
        id: "ecom/on-model-full",
        channel: "ecom",
        label: "E-commerce on-model, full length",
        ratio: "2:3",
        minLongEdge: 2000,
        showsModel: true,
        shots: [
          shot("Front, full length", "full", "standing straight to camera, full length", "full product, front-on"),
          shot("Back, full length", "full", "standing with their back to camera, full length", "full product, seen from the back"),
          shot("Side, full length", "full", "standing in profile, full length", "full product, seen from the side"),
          shot("Mid-step", "full", "caught mid-step, full length", "full product, slightly angled"),
        ],
      },
      {
        id: "ecom/on-model-half",
        channel: "ecom",
        label: "E-commerce on-model, half length",
        ratio: "4:5",
        minLongEdge: 2000,
        showsModel: true,
        shots: [
          shot("Front, half length", "medium", "framed from the head to the hips, front-on", "upper part of the product, front-on"),
          shot("Back, half length", "medium", "framed from the head to the hips, from behind", "upper part of the product, from behind"),
          shot("Close crop", "close", "framed from the chin to the waist, showing the neckline and fit", "neckline and upper detail"),
        ],
      },
    ],
  },
  {
    id: "lookbook",
    label: "Lookbook",
    variants: [
      {
        id: "lookbook",
        channel: "lookbook",
        label: "Lookbook",
        ratio: "4:5",
        minLongEdge: 2000,
        showsModel: true,
        shots: [
          shot("Wide, in motion", "wide", "walking through the scene, small in the frame", "set in the scene as the clear subject"),
          shot("Fabric and finish", "detail", "close on the material and its finishing, a hand or edge of the body in frame", "close on the material and its finishing"),
          shot("Portrait", "medium", "upper-body portrait, composed and direct", "upper part of the product, close and composed"),
          shot("Pause", "medium", "pausing, seated or leaning, relaxed", "resting in the scene, slightly angled"),
          shot("Silhouette", "wide", "seen from behind, looking away, strong silhouette", "strong silhouette against the setting"),
          shot("Back view", "medium", "back view, showing the back of the garment", "back of the product, seen close"),
        ],
      },
    ],
  },
  {
    id: "campaign",
    label: "Campaign",
    variants: [
      {
        id: "campaign",
        channel: "campaign",
        label: "Campaign",
        ratio: "16:9",
        minLongEdge: 2400,
        showsModel: true,
        shots: [
          shot("Establishing wide", "wide", "a small figure in a vast setting, the setting sets the mood", "the product placed in a vast setting, the setting sets the mood"),
          shot("Hero", "wide", "the figure and the product as the clear subject, cinematic", "the product as the clear subject, cinematic"),
          shot("Product in place", "medium", "the product worn and in use, in the environment", "the product in the environment"),
          shot("Detail in place", "detail", "a detail of the product, the environment soft behind", "a detail of the product, the environment soft behind"),
        ],
      },
    ],
  },
  {
    id: "instagram",
    label: "Instagram",
    variants: [
      {
        id: "instagram/post",
        channel: "instagram",
        label: "Instagram post",
        ratio: "4:5",
        minLongEdge: 1350,
        showsModel: true,
        shots: [
          shot("Hero", "medium", "the product worn, strong and simple composition", "the product alone, strong and simple composition"),
          shot("Detail", "detail", "close on a detail of the product", "close on a detail of the product"),
          shot("In motion", "wide", "moving through the scene, slightly off-center", "set in the scene, slightly off-center"),
          shot("Object", "flat", "the product laid out as an object, shot from above", "the product laid out as an object, shot from above"),
        ],
      },
      {
        id: "instagram/story",
        channel: "instagram",
        label: "Instagram story and reel cover",
        ratio: "9:16",
        minLongEdge: 1920,
        showsModel: true,
        copySpace: "the upper third and the lower fifth stay calm for titles and interface",
        shots: [
          shot("Vertical hero", "full", "full-height figure, the product clearly visible", "the product, full height, clearly visible"),
          shot("Detail frame", "detail", "close on a detail of the product", "close on a detail of the product"),
          shot("Reel cover", "medium", "centered figure with room above for a title", "centered product with room above for a title"),
        ],
      },
    ],
  },
  {
    id: "banner",
    label: "Web banner",
    variants: [
      {
        id: "banner",
        channel: "banner",
        label: "Web banner",
        ratio: "21:9",
        minLongEdge: 2400,
        showsModel: true,
        copySpace: "one side of the frame stays empty and calm for headline and button",
        shots: [
          shot("Subject left", "wide", "the figure on the left third, the right side empty", "the product on the left third, the right side empty"),
          shot("Subject right", "wide", "the figure on the right third, the left side empty", "the product on the right third, the left side empty"),
          shot("Close with space above", "medium", "a closer view low in the frame, empty space above", "a closer view low in the frame, empty space above"),
        ],
      },
    ],
  },
];

export const CHANNEL_IDS = CHANNELS.map((c) => c.id);

export const ALL_VARIANTS: ChannelVariant[] = CHANNELS.flatMap((c) => c.variants);

/**
 * Resolves "ecom" to all its variants, "instagram/story" to one variant.
 * Throws a readable error for unknown names.
 */
export function resolveChannel(name: string): ChannelVariant[] {
  const key = name.trim().toLowerCase();
  const channel = CHANNELS.find((c) => c.id === key);
  if (channel) return channel.variants;
  const variant = ALL_VARIANTS.find((v) => v.id === key);
  if (variant) return [variant];
  const known = [...CHANNEL_IDS, ...ALL_VARIANTS.filter((v) => v.id.includes("/")).map((v) => v.id)];
  throw new Error(`Unknown channel "${name}". Choose one of: ${known.join(", ")}.`);
}
