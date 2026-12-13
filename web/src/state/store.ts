import { useSyncExternalStore } from "react";
import { parse, stringify } from "yaml";
import { ADAPTERS } from "@core/adapters/index.js";
import { checkImage, countBatch, type ImageReport } from "@core/check/index.js";
import { buildDraft, estimateHardness, suggestWithModel, type Suggestion } from "@core/extract/draft.js";
import { extractPalette } from "@core/extract/palette.js";
import { buildPack, resolveVariants, type PromptPack } from "@core/generate/pack.js";
import { buildShotlist, type Shotlist } from "@core/generate/shotlist.js";
import type { ImageModelId } from "@core/generate/types.js";
import { PROVIDER_IDS, createProvider, testConnection } from "@core/providers/index.js";
import { OLLAMA_DEFAULT_URL, normalizeOllamaHost } from "@core/providers/ollama.js";
import type { Creativity, Provider, ProviderId } from "@core/providers/types.js";
import { validateBrand, type Brand, type ParseResult } from "@core/schema/index.js";
import { decodePixels, prepareForModel } from "../lib/canvas.js";
import { parseBrief } from "../lib/brief.js";
import { upsertBatch, type BatchRecord } from "../lib/history.js";
import { BLANK_BRAND, EXAMPLES } from "./examples.js";

/* ------------------------------------------------------------------ types */

/** The brand as a plain object while it is being edited (it may be invalid for a moment). */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type Draft = Record<string, any>;

export interface ProviderSettings {
  model: string;
  baseUrl: string;
  creativity: Creativity;
  /** Allow pictures to be sent to this provider (checks and brand extraction). */
  sendImages: boolean;
  /** Keep the key in this browser's localStorage. Off by default. */
  remember: boolean;
}

export interface ProviderStatus {
  state: "none" | "testing" | "connected" | "failed";
  latencyMs?: number;
  vision?: boolean;
  modelIds: string[];
  problems: string[];
}

export type Role = "prompts" | "vision" | "extract";

export interface RefImage {
  id: string;
  name: string;
  url: string;
  file: File;
}

export interface GenerateResult {
  pack: PromptPack;
  shotlist: Shotlist;
  product: string;
  channel: string;
  at: number;
}

export interface GenerateState {
  text: string;
  channel: string;
  models: ImageModelId[];
  running: boolean;
  error?: string;
  result?: GenerateResult;
  variantId?: string;
  modelTab: ImageModelId;
  /** Frames the user ticked off as shot, keyed by "variant#frame". */
  done: Record<string, boolean>;
}

export interface CheckItem {
  id: string;
  name: string;
  url: string;
  file: File;
  state: "loading" | "ready" | "error";
  report?: ImageReport;
  message?: string;
}

export interface CheckState {
  channel: string;
  items: CheckItem[];
  selected: number;
  batchId: string;
  /** The brand changed since the images were last checked. */
  stale: boolean;
  aiRunning: boolean;
  /** Shown under the report: what the model did or why it did not run. */
  note?: string;
}

export interface AppState {
  draft: Draft;
  parsed: ParseResult;
  /** The last brand that passed validation; other screens use this one. */
  brand: Brand | undefined;
  undo?: { draft: Draft; label: string };
  providers: Record<ProviderId, ProviderSettings>;
  /** Keys live here, in tab memory. They reach localStorage only when "Remember on this device" is on. */
  keys: Record<ProviderId, string>;
  status: Record<ProviderId, ProviderStatus>;
  roles: Record<Role, ProviderId | "off">;
  history: BatchRecord[];
  references: RefImage[];
  generate: GenerateState;
  check: CheckState;
}

/* ------------------------------------------------------------ persistence */

const KEY_BRAND = "lookforge.brand";
const KEY_SETTINGS = "lookforge.settings";
const KEY_HISTORY = "lookforge.history";

function read(key: string): string | null {
  try {
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
}

function write(key: string, value: string | null): void {
  try {
    if (value === null) window.localStorage.removeItem(key);
    else window.localStorage.setItem(key, value);
  } catch {
    // Storage can be full or blocked; the app keeps working for this session.
  }
}

interface SavedProvider extends Partial<ProviderSettings> {
  apiKey?: string;
}

interface SavedSettings {
  v: 1;
  providers?: Partial<Record<ProviderId, SavedProvider>>;
  roles?: Partial<Record<Role, ProviderId | "off">>;
  generate?: { channel?: string; models?: ImageModelId[] };
  check?: { channel?: string };
}

function readJson<T>(key: string): T | undefined {
  const raw = read(key);
  if (!raw) return undefined;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return undefined;
  }
}

/* --------------------------------------------------------------- defaults */

const emptyStatus = (): ProviderStatus => ({ state: "none", modelIds: [], problems: [] });

const defaultSettings = (id: ProviderId): ProviderSettings => ({
  model: "",
  baseUrl: id === "ollama" ? OLLAMA_DEFAULT_URL : "",
  creativity: "balanced",
  sendImages: true,
  remember: false,
});

const ALL_IMAGE_MODELS: ImageModelId[] = ["midjourney", "flux", "gemini", "gpt-image"];

function perProvider<T>(make: (id: ProviderId) => T): Record<ProviderId, T> {
  return Object.fromEntries(PROVIDER_IDS.map((id) => [id, make(id)])) as Record<ProviderId, T>;
}

function evaluate(draft: Draft, previous?: Brand): { parsed: ParseResult; brand: Brand | undefined } {
  const parsed = validateBrand(draft);
  return { parsed, brand: parsed.ok ? parsed.brand : previous };
}

function initialDraft(): Draft {
  const saved = read(KEY_BRAND);
  if (saved) {
    try {
      const data = parse(saved) as unknown;
      if (data && typeof data === "object") return data as Draft;
    } catch {
      // fall through to the example
    }
  }
  return parse(EXAMPLES[0]?.yaml ?? "") as Draft;
}

function initialState(): AppState {
  const saved = readJson<SavedSettings>(KEY_SETTINGS);
  const providers = perProvider((id) => ({ ...defaultSettings(id) }));
  const keys = perProvider(() => "");
  for (const id of PROVIDER_IDS) {
    const s = saved?.providers?.[id];
    if (!s) continue;
    const { apiKey, ...rest } = s;
    providers[id] = { ...providers[id], ...rest };
    if (providers[id].remember && typeof apiKey === "string") keys[id] = apiKey;
  }
  const draft = initialDraft();
  const { parsed, brand } = evaluate(draft);
  const channel = saved?.generate?.channel ?? "lookbook";
  return {
    draft,
    parsed,
    brand,
    providers,
    keys,
    status: perProvider(emptyStatus),
    roles: { prompts: "off", vision: "off", extract: "off", ...saved?.roles },
    history: readJson<BatchRecord[]>(KEY_HISTORY) ?? [],
    references: [],
    generate: {
      text: "",
      channel,
      models: saved?.generate?.models?.length ? saved.generate.models : [...ALL_IMAGE_MODELS],
      running: false,
      modelTab: saved?.generate?.models?.[0] ?? "midjourney",
      done: {},
    },
    check: {
      channel: saved?.check?.channel ?? "lookbook",
      items: [],
      selected: 0,
      batchId: newId(),
      stale: false,
      aiRunning: false,
    },
  };
}

/* ------------------------------------------------------------------ store */

let state: AppState = initialState();
const listeners = new Set<() => void>();

function newId(): string {
  return `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 7)}`;
}

function commit(next: AppState): void {
  state = next;
  for (const l of listeners) l();
}

function patch(partial: Partial<AppState>): void {
  commit({ ...state, ...partial });
}

export const getState = (): AppState => state;

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function useApp(): AppState {
  return useSyncExternalStore(subscribe, getState, getState);
}

function saveSettings(): void {
  const providers: SavedSettings["providers"] = {};
  for (const id of PROVIDER_IDS) {
    const s = state.providers[id];
    providers[id] = { ...s, ...(s.remember && state.keys[id] ? { apiKey: state.keys[id] } : {}) };
  }
  const data: SavedSettings = {
    v: 1,
    providers,
    roles: state.roles,
    generate: { channel: state.generate.channel, models: state.generate.models },
    check: { channel: state.check.channel },
  };
  write(KEY_SETTINGS, JSON.stringify(data));
}

let brandTimer: ReturnType<typeof setTimeout> | undefined;
function saveBrandSoon(): void {
  clearTimeout(brandTimer);
  brandTimer = setTimeout(() => write(KEY_BRAND, stringify(state.draft)), 300);
}

/** Writes the brand to this browser now (it is also saved a moment after every edit). */
export function saveBrandNow(): void {
  clearTimeout(brandTimer);
  write(KEY_BRAND, stringify(state.draft));
}

/* ------------------------------------------------------------------ brand */

const clone = <T,>(value: T): T => JSON.parse(JSON.stringify(value)) as T;

function applyDraft(draft: Draft, undo?: AppState["undo"]): void {
  const { parsed, brand } = evaluate(draft, state.brand);
  const changed = JSON.stringify(brand) !== JSON.stringify(state.brand);
  patch({
    draft,
    parsed,
    brand,
    undo,
    check: changed && state.check.items.length > 0 ? { ...state.check, stale: true } : state.check,
  });
  saveBrandSoon();
}

/** Edit the brand: the function changes a copy, which is then validated. */
export function editBrand(mutate: (draft: Draft) => void): void {
  const next = clone(state.draft);
  mutate(next);
  applyDraft(next);
}

export function loadExample(id: string): void {
  const example = EXAMPLES.find((e) => e.id === id);
  if (example) applyDraft(parse(example.yaml) as Draft);
}

export function newBlankBrand(): void {
  applyDraft(clone(BLANK_BRAND));
}

/** Loads brand.yaml text. Returns a problem in plain words, or nothing when it worked. */
export function importYaml(text: string): string | undefined {
  let data: unknown;
  try {
    data = parse(text);
  } catch {
    return "That file is not valid YAML.";
  }
  if (!data || typeof data !== "object" || Array.isArray(data)) return "That file does not look like a brand.yaml.";
  applyDraft(data as Draft);
  return undefined;
}

export function exportYaml(): string {
  const source = state.brand ?? state.draft;
  return `# Exported from lookforge. Check it with: lookforge validate brand.yaml\n${stringify(source)}`;
}

export function undoBrand(): void {
  if (state.undo) applyDraft(state.undo.draft);
}

/* ------------------------------------------------------------- references */

const MAX_REFERENCES = 30;

export function addReferences(files: File[]): void {
  const images = files.filter((f) => f.type.startsWith("image/"));
  if (images.length === 0) return;
  const added = images.slice(0, MAX_REFERENCES - state.references.length).map((file) => ({
    id: newId(),
    name: file.name,
    url: URL.createObjectURL(file),
    file,
  }));
  patch({ references: [...state.references, ...added] });
}

export function removeReference(id: string): void {
  const gone = state.references.find((r) => r.id === id);
  if (gone) URL.revokeObjectURL(gone.url);
  patch({ references: state.references.filter((r) => r.id !== id) });
}

/**
 * Measures the palette of the moodboard pictures and puts it into the brand. With a
 * connected model that may see pictures, it also suggests light, camera, mood and rules.
 * Returns a sentence for the user.
 */
export async function extractFromReferences(): Promise<string> {
  const refs = state.references.slice(0, MAX_REFERENCES);
  if (refs.length === 0) return "Drop reference pictures on the moodboard first.";

  const pixels = [];
  const readable: RefImage[] = [];
  for (const ref of refs) {
    try {
      pixels.push(await decodePixels(ref.file));
      readable.push(ref);
    } catch {
      // skipped; reported by the count below
    }
  }
  if (pixels.length === 0) return "None of the files could be read as pictures.";
  const palette = extractPalette(pixels);
  if (palette.length === 0) return "No colors could be measured (the pictures may be fully transparent).";

  let suggestion: Suggestion | undefined;
  let modelNote = "";
  const model = visionProvider();
  if (model) {
    try {
      const images = [];
      for (const ref of readable.slice(0, 10)) images.push(await prepareForModel(ref.file, 768));
      suggestion = await suggestWithModel(model.provider, images, palette);
    } catch (error) {
      modelNote = ` The model did not give a usable suggestion (${error instanceof Error ? error.message : "unknown error"}), so only the palette changed.`;
    }
  }

  const name = typeof state.draft.name === "string" ? state.draft.name : "New Brand";
  const draft = buildDraft({
    name,
    palette,
    hardness: estimateHardness(pixels),
    ...(suggestion ? { suggestion } : {}),
  });
  const next = clone(state.draft);
  if (suggestion) {
    for (const key of ["tagline", "segment", "palette", "lighting", "camera", "composition", "materials", "backgrounds", "mood", "do", "dont"]) {
      next[key] = (draft.brand as Draft)[key];
    }
    next.palette = { ...(draft.brand.palette as Draft), forbidden: state.draft.palette?.forbidden ?? [] };
  } else {
    next.palette = { colors: palette, forbidden: state.draft.palette?.forbidden ?? [] };
  }
  applyDraft(next, { draft: state.draft, label: "extract" });
  return suggestion
    ? `Palette measured from ${pixels.length} picture${pixels.length === 1 ? "" : "s"}; light, camera, mood and rules suggested by ${model?.label}. Check them, then Undo if you prefer your old brand.`
    : `Palette measured from ${pixels.length} picture${pixels.length === 1 ? "" : "s"}.${modelNote}`;
}

/* -------------------------------------------------------------- providers */

export function providerFor(id: ProviderId): Provider {
  const s = state.providers[id];
  const apiKey = state.keys[id].trim();
  return createProvider(id, {
    ...(apiKey ? { apiKey } : {}),
    ...(s.model.trim() ? { model: s.model.trim() } : {}),
    ...(id === "ollama"
      ? { baseUrl: normalizeOllamaHost(s.baseUrl) }
      : s.baseUrl.trim()
        ? { baseUrl: s.baseUrl.trim() }
        : {}),
    browser: true,
    timeoutMs: 90_000,
  });
}

export const isConnected = (id: ProviderId): boolean => state.status[id].state === "connected";

export function connectedIds(s: AppState = state): ProviderId[] {
  return PROVIDER_IDS.filter((id) => s.status[id].state === "connected");
}

interface Ready {
  provider: Provider;
  id: ProviderId;
  model: string;
  label: string;
}

function readyFor(role: Role): Ready | undefined {
  const id = state.roles[role];
  if (id === "off" || !isConnected(id)) return undefined;
  const model = state.providers[id].model.trim();
  if (!model) return undefined;
  const provider = providerFor(id);
  return { provider, id, model, label: provider.label };
}

/** The vision model for checks and extraction, when one is connected and allowed to see pictures. */
function visionProvider(): Ready | undefined {
  const ready = readyFor("extract");
  return ready && ready.provider.analyzeImage && state.providers[ready.id].sendImages ? ready : undefined;
}

export function setProviderSetting(id: ProviderId, partial: Partial<ProviderSettings>): void {
  patch({ providers: { ...state.providers, [id]: { ...state.providers[id], ...partial } } });
}

export function setKey(id: ProviderId, key: string): void {
  patch({
    keys: { ...state.keys, [id]: key },
    status: { ...state.status, [id]: emptyStatus() },
  });
}

export function setRole(r: Role, id: ProviderId | "off"): void {
  patch({ roles: { ...state.roles, [r]: id } });
  saveSettings();
}

function autoAssignRoles(id: ProviderId): void {
  const roles = { ...state.roles };
  const status = state.status[id];
  if (roles.prompts === "off") roles.prompts = id;
  if (status.vision) {
    if (roles.vision === "off") roles.vision = id;
    if (roles.extract === "off") roles.extract = id;
  }
  patch({ roles });
}

/** "Test connection": list models, send one short request, send one tiny picture. */
export async function testProvider(id: ProviderId): Promise<void> {
  patch({ status: { ...state.status, [id]: { ...emptyStatus(), state: "testing" } } });
  try {
    const provider = providerFor(id);
    const model = state.providers[id].model.trim() || undefined;
    const result = await testConnection(provider, model);
    patch({
      status: {
        ...state.status,
        [id]: {
          state: result.ok ? "connected" : "failed",
          ...(result.latencyMs !== undefined ? { latencyMs: result.latencyMs } : {}),
          ...(result.vision !== undefined ? { vision: result.vision } : {}),
          modelIds: result.modelIds ?? [],
          problems: result.problems,
        },
      },
    });
    if (result.ok) autoAssignRoles(id);
  } catch (error) {
    patch({
      status: {
        ...state.status,
        [id]: { ...emptyStatus(), state: "failed", problems: [error instanceof Error ? error.message : "The test could not run."] },
      },
    });
  }
}

/** "Save": keeps the settings, and the key too only when "Remember on this device" is on. */
export function saveProviderSettings(): void {
  saveSettings();
}

export function disconnectProvider(id: ProviderId): void {
  const roles = { ...state.roles };
  for (const r of ["prompts", "vision", "extract"] as Role[]) if (roles[r] === id) roles[r] = "off";
  patch({
    keys: { ...state.keys, [id]: "" },
    status: { ...state.status, [id]: emptyStatus() },
    providers: { ...state.providers, [id]: { ...defaultSettings(id) } },
    roles,
  });
  saveSettings();
}

/** Turning "Remember" off removes the stored key straight away. */
export function setRemember(id: ProviderId, remember: boolean): void {
  setProviderSetting(id, { remember });
  saveSettings();
}

/* --------------------------------------------------------------- generate */

export function setGenerate(partial: Partial<GenerateState>): void {
  patch({ generate: { ...state.generate, ...partial } });
  if ("channel" in partial || "models" in partial) saveSettings();
}

export function toggleDone(key: string): void {
  const done = { ...state.generate.done, [key]: !state.generate.done[key] };
  patch({ generate: { ...state.generate, done } });
}

export async function runGenerate(): Promise<void> {
  const g = state.generate;
  const brand = state.brand;
  if (!brand) {
    setGenerate({ error: "The brand file has problems. Fix them on the Brand screen first." });
    return;
  }
  const brief = parseBrief(g.text);
  if (!brief.product) {
    setGenerate({ error: 'Say what the shot is of, for example "Lookbook for the oversized hoodie, 6 frames, desert at dusk".' });
    return;
  }
  if (brief.frames !== undefined && (brief.frames < 1 || brief.frames > 24)) {
    setGenerate({ error: "Frames must be from 1 to 24." });
    return;
  }
  if (g.models.length === 0) {
    setGenerate({ error: "Choose at least one image model." });
    return;
  }
  const channel = brief.channel ?? g.channel;
  setGenerate({ running: true, error: undefined, channel });

  try {
    const planner = readyFor("prompts");
    const pack = await buildPack({
      brand,
      channels: [channel],
      brief: {
        product: brief.product,
        ...(brief.request ? { request: brief.request } : {}),
        ...(brief.frames !== undefined ? { frames: brief.frames } : {}),
      },
      adapters: g.models.map((m) => ADAPTERS[m]),
      ...(planner
        ? {
            planner: {
              provider: planner.provider,
              providerId: planner.id,
              model: planner.model,
              creativity: state.providers[planner.id].creativity,
            },
          }
        : {}),
    });
    const shotlist = buildShotlist({
      brand,
      channels: [channel],
      products: [brief.product],
      ...(brief.frames !== undefined ? { frames: brief.frames } : {}),
    });
    const first = pack.variants[0]?.id;
    patch({
      generate: {
        ...state.generate,
        running: false,
        result: { pack, shotlist, product: brief.product, channel, at: Date.now() },
        ...(first ? { variantId: first } : {}),
        modelTab: g.models.includes(state.generate.modelTab) ? state.generate.modelTab : (g.models[0] ?? "midjourney"),
        done: {},
      },
    });
  } catch (error) {
    patch({
      generate: {
        ...state.generate,
        running: false,
        error: error instanceof Error ? error.message : "Could not build the prompts.",
      },
    });
  }
}

/* ------------------------------------------------------------------ check */

let queue: Promise<void> = Promise.resolve();
const enqueue = (job: () => Promise<void>): Promise<void> => {
  queue = queue.then(job, job);
  return queue;
};

function setItems(items: CheckItem[], extra: Partial<CheckState> = {}): void {
  patch({ check: { ...state.check, items, ...extra } });
}

function updateItem(id: string, partial: Partial<CheckItem>): void {
  setItems(state.check.items.map((i) => (i.id === id ? { ...i, ...partial } : i)));
}

function recordBatch(): void {
  const { items, channel, batchId } = state.check;
  const brand = state.brand;
  if (!brand || items.some((i) => i.state === "loading")) return;
  const reports = items.flatMap((i) => (i.report ? [i.report] : []));
  if (reports.length === 0) return;
  const c = countBatch(reports);
  const model = reports.some((r) => r.vision) ? `${state.roles.vision}` : undefined;
  const record: BatchRecord = {
    id: batchId,
    brand: brand.name,
    channel,
    at: Date.now(),
    total: c.total,
    average: c.averageScore,
    onBrand: c.onBrand,
    fix: c.fix,
    off: c.off,
    ...(model && model !== "off" ? { model } : {}),
  };
  const history = upsertBatch(state.history, record);
  patch({ history });
  write(KEY_HISTORY, JSON.stringify(history));
}

async function analyze(item: CheckItem): Promise<void> {
  const brand = state.brand;
  if (!brand) {
    updateItem(item.id, { state: "error", message: "The brand file has problems. Fix them on the Brand screen first." });
    return;
  }
  try {
    const pixels = await decodePixels(item.file);
    const variants = resolveVariants([state.check.channel]);
    const report = await checkImage({ brand, file: item.name, pixels, variants });
    updateItem(item.id, { state: "ready", report, message: undefined });
  } catch (error) {
    updateItem(item.id, { state: "error", message: error instanceof Error ? error.message : "Could not check this picture." });
  }
}

export function addCheckImages(files: File[]): void {
  const images = files.filter((f) => f.type.startsWith("image/"));
  if (images.length === 0) return;
  const items: CheckItem[] = images.map((file) => ({
    id: newId(),
    name: file.name,
    url: URL.createObjectURL(file),
    file,
    state: "loading",
  }));
  const wasEmpty = state.check.items.length === 0;
  setItems([...state.check.items, ...items], wasEmpty ? { selected: 0 } : {});
  for (const item of items) void enqueue(() => analyze(item));
  void enqueue(async () => recordBatch());
}

export function selectCheck(index: number): void {
  patch({ check: { ...state.check, selected: index } });
}

export function removeCheck(id: string): void {
  const gone = state.check.items.find((i) => i.id === id);
  if (gone) URL.revokeObjectURL(gone.url);
  const items = state.check.items.filter((i) => i.id !== id);
  patch({ check: { ...state.check, items, selected: Math.min(state.check.selected, Math.max(0, items.length - 1)) } });
  void enqueue(async () => recordBatch());
}

export function clearCheck(): void {
  for (const i of state.check.items) URL.revokeObjectURL(i.url);
  patch({ check: { ...state.check, items: [], selected: 0, batchId: newId(), stale: false, note: undefined } });
}

/** Local checks again (the brand or the channel changed). Model opinions are dropped: ask again. */
export function recheckAll(): void {
  const items = state.check.items.map((i) => ({ ...i, state: "loading" as const }));
  setItems(items, { stale: false, note: undefined });
  for (const item of items) void enqueue(() => analyze(item));
  void enqueue(async () => recordBatch());
}

export function setCheckChannel(channel: string): void {
  patch({ check: { ...state.check, channel } });
  saveSettings();
  if (state.check.items.length > 0) recheckAll();
}

/** Asks the connected vision model about every picture in the batch. Pictures go only to that provider. */
export async function runAiCheck(): Promise<void> {
  const brand = state.brand;
  const ready = readyFor("vision");
  const items = state.check.items.filter((i) => i.state === "ready");
  if (!brand || items.length === 0) return;
  if (!ready || !ready.provider.analyzeImage) {
    patch({ check: { ...state.check, note: "Connect a model that can read pictures on the Models screen first." } });
    return;
  }
  if (!state.providers[ready.id].sendImages) {
    patch({ check: { ...state.check, note: `Sending pictures to ${ready.label} is switched off on the Models screen.` } });
    return;
  }
  patch({ check: { ...state.check, aiRunning: true, note: undefined } });
  const variants = resolveVariants([state.check.channel]);
  let failed = 0;
  for (const item of items) {
    try {
      const [pixels, image] = await Promise.all([decodePixels(item.file), prepareForModel(item.file)]);
      const report = await checkImage({ brand, file: item.name, pixels, variants, model: { provider: ready.provider, image } });
      if (report.visionError) failed++;
      updateItem(item.id, { report });
    } catch (error) {
      failed++;
      updateItem(item.id, { message: error instanceof Error ? error.message : "Could not check this picture." });
    }
  }
  patch({
    check: {
      ...state.check,
      aiRunning: false,
      note:
        failed === 0
          ? `Checked by ${ready.label} (${ready.model}).`
          : `${failed} of ${items.length} pictures got no answer from ${ready.label}. The local checks still count.`,
    },
  });
  recordBatch();
}
