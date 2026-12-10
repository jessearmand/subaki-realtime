// The visitor's opaque memory id, created once per browser and kept in localStorage.
//
// It is the only identity the app has: no names, no emails. It is passed to
// ElevenLabs as the session `userId` (so stored conversations are attributable)
// and to mem0 as `user_id`. Clearing site data starts a fresh memory.
//
// Storage is per browser and per origin, so each one mints its own id and sees
// only its own calls and memories. Signed in, the account holds the id instead
// (lib/auth/client.ts): the first browser gives the account the id it already
// has, and every browser then takes the account's id with `setMemoryUserId`.

import { MEMORY_USER_ID_PREFIX, isMemoryUserId } from "./ids";

const KEY = "tsubaki.memory-user";

// This page load's id when storage can't hold it (blocked, or a write threw).
// Once set it wins over storage: otherwise an adopted id that failed to save
// would lose to the old one still readable there.
let fallback: string | undefined;
// This page load made the id, so no history can be under it yet.
let minted = false;

function mint(): string {
  minted = true;
  return `${MEMORY_USER_ID_PREFIX}${crypto.randomUUID()}`;
}

export function getMemoryUserId(): string {
  if (fallback) return fallback;
  try {
    const saved = localStorage.getItem(KEY);
    if (isMemoryUserId(saved)) return saved;
    const id = mint();
    localStorage.setItem(KEY, id);
    return id;
  } catch {
    // Storage blocked (private mode, policy): remember for this page load only.
    fallback ??= mint();
    return fallback;
  }
}

/**
 * The id this browser held before this page load, or null if it had none (or
 * this load made one). Only such an id can carry history to an account.
 */
export function existingMemoryUserId(): string | null {
  if (minted) return null;
  if (fallback) return fallback;
  try {
    const saved = localStorage.getItem(KEY);
    return isMemoryUserId(saved) ? saved : null;
  } catch {
    return null;
  }
}

/**
 * Adopt an id minted by another browser, or the account's. Every reader calls `getMemoryUserId`
 * at the moment it needs the id, so the change reaches the next history load
 * and the next call; a call already running keeps the id it started with.
 * Returns false, and changes nothing, for a malformed id.
 */
export function setMemoryUserId(id: string): boolean {
  if (!isMemoryUserId(id)) return false;
  try {
    localStorage.setItem(KEY, id);
    // Saved: storage is the truth again.
    fallback = undefined;
  } catch {
    // Storage blocked or full: hold it for this page load. getMemoryUserId
    // reads this first, so the old id still in storage can't come back.
    fallback = id;
  }
  return true;
}
