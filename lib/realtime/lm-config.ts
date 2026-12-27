// Catalog of LM models + backends for the cascade (STT → LM → TTS) engine.
//
// Single source of truth, edited as data in `config/lm-models.json` — so changing
// which model the cascade uses is a config edit, not a code change, and there's no
// need to pull a live model list. Read by both the server route (`app/api/llm`,
// which resolves a backend's URL + secret env key) and the client agent config
// (`cascade-agent.ts`, which picks the model). Only env var *names* and public
// API URLs live here; secret values stay in fnox and are read server-side.

import catalog from "@/config/lm-models.json";
import type { Lang } from "@/lib/lang";
import { ELEVENLABS_TTS_MODEL } from "@/lib/realtime/realtime-model-config";

export interface LmBackendConfig {
  /** OpenAI-compatible chat-completions endpoint. */
  url: string;
  /** Name of the secret env var holding the bearer token (read server-side only).
   *  Empty string = keyless backend (local server); no Authorization header sent. */
  envKey: string;
  /** Send chat_template_kwargs.enable_thinking:false (reasoning models). Must be
   *  false for APIs that reject unknown fields (e.g. Mistral). */
  supportsThinking: boolean;
  /** Takes OpenAI-style function tools, so the LM can search the web. Absent = no. */
  supportsTools?: boolean;
  /** Extra fields merged verbatim into the upstream chat-completions body — for
   *  backend-specific dialect knobs (e.g. Tinker's reasoning_effort). Cannot
   *  override model/messages/stream. */
  extraBody?: Record<string, unknown>;
}

export interface LmModel {
  /** Stable key used by `default` / a persona's `lmModelId`. */
  id: string;
  /** Human label, shown in the Providers model picker. */
  label: string;
  /** Backend id — a key of `backends`. */
  backend: string;
  /** Upstream model id (HF repo or Mistral model name). */
  model: string;
  temperature: number;
  /** Output cap. A model that always reasons spends part of it on thinking. */
  maxTokens: number;
  /** Like the backend's `extraBody`, for this model only; wins over it. */
  extraBody?: Record<string, unknown>;
  /** Session languages it can hold a conversation in. Absent = all. */
  langs?: Lang[];
}

interface LmCatalog {
  default: string;
  backends: Record<string, LmBackendConfig>;
  models: LmModel[];
}

const CONFIG = catalog as unknown as LmCatalog;

export const LM_BACKENDS: Record<string, LmBackendConfig> = CONFIG.backends;
export const LM_MODELS: LmModel[] = CONFIG.models;

/** The Vercel AI Gateway backend, whose models belong to the VERCEL CASCADE row. */
const GATEWAY_LM_BACKEND = "gateway";

/** Look up a backend by id (undefined if not in the catalog). */
export function resolveLmBackend(id: string): LmBackendConfig | undefined {
  return LM_BACKENDS[id];
}

/** The catalog's extra request fields for a model on a backend. Looked up by
 *  upstream model id, which is what the browser sends to /api/llm. */
export function lmExtraBody(backendId: string, model: string): Record<string, unknown> {
  const entry = LM_MODELS.find((m) => m.backend === backendId && m.model === model);
  return { ...LM_BACKENDS[backendId]?.extraBody, ...entry?.extraBody };
}

/** Resolve a model by id, falling back to the catalog `default`, then the first
 *  entry — so a stale/empty id never breaks a call. */
export function resolveLmModel(id?: string): LmModel {
  return (
    (id ? LM_MODELS.find((m) => m.id === id) : undefined) ??
    LM_MODELS.find((m) => m.id === CONFIG.default) ??
    LM_MODELS[0]
  );
}

/** The catalog default — the model every cascade persona uses unless it pins one. */
export const DEFAULT_LM_MODEL: LmModel = resolveLmModel(CONFIG.default);

/** Selectable LM models for a provider's engine. Only the two cascades draw from
 *  the catalog: VERCEL CASCADE offers what the gateway serves, MISTRAL the rest.
 *  Every other engine is a single fixed realtime model (so the Providers view
 *  shows no model picker for them). */
export function lmModelsForEngine(engine?: string): LmModel[] {
  if (engine === "cascade") return LM_MODELS.filter((m) => m.backend !== GATEWAY_LM_BACKEND);
  if (engine === "gateway-cascade") {
    return LM_MODELS.filter((m) => m.backend === GATEWAY_LM_BACKEND);
  }
  return [];
}

/** MODEL label for a provider wherever the UI shows one (sidebar, call header,
 *  transcript drawer, providers table). Cascade reflects the *picked* catalog
 *  model — not the static string in lib/data.ts, which can't know the runtime
 *  selection. ElevenLabs shows the TTS model of the active language's agents.
 *  Every other engine has a single fixed model. */
export function providerModelLabel(
  provider: { engine?: string; model: string },
  /** The LM picked on this provider's row. */
  lmModelId: string | undefined,
  lang: Lang,
): string {
  switch (provider.engine) {
    case "cascade":
    case "gateway-cascade":
      return `cascade · ${resolveLmModel(lmModelId).id.replace(/^gateway-/, "")}`;
    case "elevenlabs":
      return `agents · ${ELEVENLABS_TTS_MODEL[lang]}`;
    default:
      return provider.model;
  }
}
