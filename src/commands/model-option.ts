import {
  configFromEnv,
  parseModelSpec,
  PROVIDER_INFO,
  ProviderError,
  providerFromSpec,
} from "../providers/index.js";
import type { Provider, ProviderId } from "../providers/types.js";
import type { Io } from "./io.js";

export interface ConnectedModel {
  provider: Provider;
  id: ProviderId;
  model: string;
  /** "provider:model", safe to print (never contains a key). */
  label: string;
}

type Env = Record<string, string | undefined>;

/**
 * Turns a `--model provider:model-id` option into a ready provider. Prints the
 * reason and returns undefined when it cannot be set up.
 */
export function connectModel(spec: string, env: Env, io: Io): ConnectedModel | undefined {
  try {
    const { id } = parseModelSpec(spec);
    const info = PROVIDER_INFO[id];
    if (info.needsKey && !configFromEnv(id, env).apiKey) {
      io.err(`No key for ${id}. Set ${info.env.apiKey} in your environment or in a .env file, or leave out --model.`);
      return undefined;
    }
    const target = providerFromSpec(spec, env);
    if (!target.model) {
      io.err(`--model needs a model id, for example ${id}:<model-id>. Run "lookforge models test ${id}" to list yours.`);
      return undefined;
    }
    return { provider: target.provider, id: target.id, model: target.model, label: `${target.id}:${target.model}` };
  } catch (error) {
    io.err(error instanceof ProviderError ? error.message : "Could not set up that model.");
    return undefined;
  }
}
