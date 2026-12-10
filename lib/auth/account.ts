// Server-only: the signed-in user's account record (one per record id).
//
// The account holds the visitor id that history and memory are filed under:
// the ElevenLabs session `userId`, the mem0 `user_id` and the Archil call
// paths. Those stores keep their data where it is; only the id moves from the
// browser to the account.
//
// A new account starts with a server-made id and `adopted: false`. The first
// browser that signs in with an id it already holds (the one its history is
// under) gives that id to the account, once (POST /api/account/adopt). After
// that every device gets the account's id.

import { MEMORY_USER_ID_PREFIX, isMemoryUserId } from "@/lib/memory/ids";
import { readRecord, withRecordLock, writeRecord } from "@/lib/storage/records";

export interface AccountRecord {
  v: 1;
  visitorId: string;
  /** A browser's existing id has replaced the server-made one. */
  adopted: boolean;
  /** Unix ms. */
  createdAt: number;
  adoptedAt?: number;
}

const cache = new Map<string, AccountRecord>();
const loading = new Map<string, Promise<AccountRecord>>();

export function newAccount(now = Date.now()): AccountRecord {
  return {
    v: 1,
    visitorId: `${MEMORY_USER_ID_PREFIX}${crypto.randomUUID()}`,
    adopted: false,
    createdAt: now,
  };
}

/** The account after adopting `visitorId`, or null if it can't (already adopted, or malformed). */
export function adopt(
  account: AccountRecord,
  visitorId: string,
  now = Date.now(),
): AccountRecord | null {
  if (account.adopted || !isMemoryUserId(visitorId)) return null;
  return { ...account, visitorId, adopted: true, adoptedAt: now };
}

async function loadOrCreate(recordId: string): Promise<AccountRecord> {
  const stored = await readRecord<AccountRecord>("accounts", recordId);
  if (stored && isMemoryUserId(stored.visitorId)) return stored;
  const created = newAccount();
  await writeRecord("accounts", recordId, created);
  return created;
}

export async function loadAccount(recordId: string): Promise<AccountRecord> {
  const hit = cache.get(recordId);
  if (hit) return hit;
  // Parallel first requests share one load, so they can't mint two ids.
  let pending = loading.get(recordId);
  if (!pending) {
    pending = loadOrCreate(recordId)
      .then((account) => {
        cache.set(recordId, account);
        return account;
      })
      .finally(() => loading.delete(recordId));
    loading.set(recordId, pending);
  }
  return pending;
}

/** Give the account this browser's id. Null when the account already has one. */
export async function adoptVisitorId(
  recordId: string,
  visitorId: string,
): Promise<AccountRecord | null> {
  // One adopt at a time per account, so two browsers racing can't both win.
  return withRecordLock("accounts", recordId, async () => {
    // Read the disk, not the cache.
    cache.delete(recordId);
    const next = adopt(await loadAccount(recordId), visitorId);
    if (!next) return null;
    await writeRecord("accounts", recordId, next);
    cache.set(recordId, next);
    return next;
  });
}
