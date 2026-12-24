// The providers whose API keys a signed-in user can keep in the encrypted
// store (Settings → PROVIDER KEYS). Shared by the server and the browser, so
// it holds names only, never key material.
//
// Each entry names the fnox/env secret the server already reads. That name is
// how a catalog backend's `envKey` (config/lm-models.json, voice-models.json)
// finds its provider. MEM0_API_KEY and ARCHIL_API_KEY are not here: they are
// the app's own storage, not a provider the user pays for. FAL_API_KEY is not
// here either: the fal route is due to move to the Vercel AI Gateway, so it
// stays an owner-only server key until then.

export const KEY_PROVIDERS = {
  xai: { label: "XAI", envKey: "XAI_API_KEY" },
  openai: { label: "OPENAI", envKey: "OPENAI_API_KEY" },
  gemini: { label: "GEMINI", envKey: "GEMINI_API_KEY" },
  elevenlabs: { label: "ELEVENLABS", envKey: "ELEVENLABS_API_KEY" },
  mistral: { label: "MISTRAL", envKey: "MISTRAL_API_KEY" },
  huggingface: { label: "HUGGING FACE", envKey: "HF_TOKEN" },
  tinker: { label: "TINKER", envKey: "TINKER_API_KEY" },
  // Not a voice provider: web search for the engines that have none of their own.
  firecrawl: { label: "FIRECRAWL", envKey: "FIRECRAWL_API_KEY" },
} as const satisfies Record<string, { label: string; envKey: string }>;

export type ProviderId = keyof typeof KEY_PROVIDERS;

export const PROVIDER_IDS = Object.keys(KEY_PROVIDERS) as ProviderId[];

export function isProviderId(value: unknown): value is ProviderId {
  return typeof value === "string" && Object.hasOwn(KEY_PROVIDERS, value);
}

/** The provider whose key a catalog `envKey` names, if it is one the store holds. */
export function providerForEnvKey(envKey: string): ProviderId | undefined {
  return PROVIDER_IDS.find((id) => KEY_PROVIDERS[id].envKey === envKey);
}

/** What GET /api/keys says about one provider. Never the key itself. */
export interface KeyStatus {
  provider: ProviderId;
  /** own: a key saved in Settings · server: the owner's fnox key · none: nothing to spend. */
  state: "own" | "server" | "none";
  /** Unix ms; only for "own". */
  updatedAt?: number;
}

export interface KeyStatusList {
  /** False when the server has no TSUBAKI_MASTER_KEY or no Archil disk: keys can't be saved. */
  writable: boolean;
  keys: KeyStatus[];
}
