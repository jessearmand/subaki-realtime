// Server-only: the key a caller can spend on a provider.
//
// A key the user saved in Settings comes first. Only an owner falls back to
// the keys fnox gives the server, so a signed-in non-owner spends only their
// own keys. Every route that reads a provider key from process.env goes
// through here instead.

import type { Identity } from "@/lib/auth/user";
import { readSecret } from "./store";
import { KEY_PROVIDERS, providerForEnvKey, type ProviderId } from "./providers";

type Caller = Pick<Identity, "recordId" | "owner">;

export async function resolveKey(provider: ProviderId, user: Caller): Promise<string | undefined> {
  const own = await readSecret(user.recordId, provider);
  if (own) return own;
  return user.owner ? process.env[KEY_PROVIDERS[provider].envKey] || undefined : undefined;
}

/**
 * For catalog backends (config/lm-models.json, voice-models.json), which name
 * their secret by env var. A secret the store doesn't hold (none of KEY_PROVIDERS)
 * is an owner-only server key.
 */
export async function resolveEnvKey(envKey: string, user: Caller): Promise<string | undefined> {
  const provider = providerForEnvKey(envKey);
  if (provider) return resolveKey(provider, user);
  return user.owner ? process.env[envKey] || undefined : undefined;
}

/** The caption a route returns when there is no key: says where to put one. */
export function missingKeyMessage(provider: ProviderId, user: Caller): string {
  const { envKey, label } = KEY_PROVIDERS[provider];
  return user.owner
    ? `${envKey} is not set: add a ${label} key in Settings or in fnox.`
    : `No ${label} key: add one in Settings.`;
}

export function missingEnvKeyMessage(envKey: string, user: Caller): string {
  const provider = providerForEnvKey(envKey);
  if (provider) return missingKeyMessage(provider, user);
  return user.owner
    ? `${envKey} is not set on the server (provide it via fnox).`
    : `${envKey} is not available.`;
}
