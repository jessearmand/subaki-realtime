// Server-only: what Settings shows for each provider. Never the key itself.

import type { Identity } from "@/lib/auth/user";
import { keyStoreWritable, secretDates } from "./store";
import {
  KEY_PROVIDERS,
  PROVIDER_IDS,
  type KeyStatus,
  type KeyStatusList,
  type ProviderId,
} from "./providers";

type Caller = Pick<Identity, "recordId" | "owner">;

export function statusOf(
  provider: ProviderId,
  updatedAt: number | undefined,
  caller: Caller,
): KeyStatus {
  if (updatedAt) return { provider, state: "own", updatedAt };
  const server = caller.owner && !!process.env[KEY_PROVIDERS[provider].envKey];
  return { provider, state: server ? "server" : "none" };
}

export async function keyStatusList(caller: Caller): Promise<KeyStatusList> {
  const dates = await secretDates(caller.recordId);
  return {
    writable: keyStoreWritable(),
    keys: PROVIDER_IDS.map((id) => statusOf(id, dates[id], caller)),
  };
}
