import {
  PROVIDER_IDS,
  PROVIDER_INFO,
  ProviderError,
  configFromEnv,
  isConfigured,
  parseModelSpec,
  providerFromSpec,
  testConnection,
} from "../providers/index.js";
import type { Io } from "./io.js";

type Env = Record<string, string | undefined>;

const col = (s: string, width: number) => s.padEnd(width);

/** `lookforge models list`: which providers have settings. Never prints a key. */
export function runModelsList(env: Env, io: Io): number {
  io.out(`${col("PROVIDER", 11)}${col("STATUS", 20)}${col("MODEL", 28)}SETTINGS`);
  for (const id of PROVIDER_IDS) {
    const info = PROVIDER_INFO[id];
    const config = configFromEnv(id, env);
    const ready = isConfigured(id, env);
    const status = !ready
      ? id === "custom"
        ? "no base URL"
        : "no key"
      : id === "ollama"
        ? "local, not checked"
        : id === "custom"
          ? "base URL set"
          : "key set";
    const vars = [info.env.apiKey, info.env.baseUrl, info.env.model].filter(Boolean).join(", ");
    io.out(`${col(id, 11)}${col(status, 20)}${col(config.model ?? "-", 28)}${vars}`);
  }
  io.out("");
  io.out("Settings come from the environment or a .env file. Test one with: lookforge models test <provider>[:<model-id>]");
  return 0;
}

/** `lookforge models test gemini[:model]`: list models, then try a short text and image request. */
export async function runModelsTest(spec: string, env: Env, io: Io): Promise<number> {
  let target;
  try {
    const { id } = parseModelSpec(spec);
    const info = PROVIDER_INFO[id];
    if (info.needsKey && !configFromEnv(id, env).apiKey) {
      io.err(`No key for ${id}. Set ${info.env.apiKey} in your environment or in a .env file.`);
      return 1;
    }
    target = providerFromSpec(spec, env);
  } catch (error) {
    io.err(error instanceof ProviderError ? error.message : "Could not set up that provider.");
    return 1;
  }

  const { provider, id, model } = target;
  const result = await testConnection(provider, model);

  const head = result.ok ? "connected" : "not connected";
  const count = result.modelCount !== undefined ? `, ${result.modelCount} models listed` : "";
  (result.ok ? io.out : io.err)(`${id}: ${head}${count}`);

  if (model && result.latencyMs !== undefined) io.out(`  text:   ok, ${result.latencyMs} ms (${model})`);
  if (model && result.vision !== undefined) {
    io.out(`  vision: ${result.vision ? "supported" : "not available with this model"}`);
  }
  if (!model && result.modelIds?.length) {
    const shown = result.modelIds.slice(0, 40);
    io.out("  models you can use:");
    for (const m of shown) io.out(`    ${id}:${m}`);
    if (result.modelIds.length > shown.length) {
      io.out(`    ... and ${result.modelIds.length - shown.length} more`);
    }
  }
  for (const p of result.problems) io.err(`  note:   ${p}`);
  return result.ok ? 0 : 1;
}
