// Browser side of the account: who is signed in, and the visitor id that
// history and memory are under.
//
// Once per page load, `syncAccount` reads GET /api/account. If the account has
// no browser's id yet and this browser already had one, it offers that id
// (POST /api/account/adopt); the first browser wins. Then the account's id
// replaces this browser's own, so every device files calls under one id.
// The server never trusts the id a browser sends: it uses the account's.

import { existingMemoryUserId, getMemoryUserId, setMemoryUserId } from "@/lib/memory/user-id";
import { apiFetch, onSignInExpired } from "./api-fetch";
import type { AccountInfo } from "./types";

export interface AccountSync {
  account: AccountInfo;
  /** This browser's id changed to the account's. */
  changed: boolean;
}

let pending: Promise<AccountSync | null> | null = null;

// A sync from before the sign-in expired no longer says who is signed in.
onSignInExpired(() => {
  pending = null;
});

async function readJson<T>(res: Response): Promise<T | null> {
  return (await res.json().catch(() => null)) as T | null;
}

async function run(): Promise<AccountSync | null> {
  // Read before anything can mint an id for this page load.
  const existing = existingMemoryUserId();
  const res = await apiFetch("/api/account", { cache: "no-store" });
  if (!res.ok) return null;
  let account = await readJson<AccountInfo>(res);
  if (!account) return null;

  if (account.owner && !account.adopted && existing && existing !== account.visitorId) {
    const adopt = await apiFetch("/api/account/adopt", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ visitorId: existing }),
    });
    const after = adopt.ok || adopt.status === 409 ? await readJson<AccountInfo>(adopt) : null;
    if (after?.visitorId) {
      account = after;
    } else {
      // Lost a race to another browser: read the account as it is now.
      const again = await apiFetch("/api/account", { cache: "no-store" });
      account = (again.ok && (await readJson<AccountInfo>(again))) || account;
    }
  }

  const before = getMemoryUserId();
  setMemoryUserId(account.visitorId);
  return { account, changed: before !== account.visitorId };
}

/** The account, synced once per page load. Null when the server can't say (signed out, offline). */
export function syncAccount(): Promise<AccountSync | null> {
  pending ??= run().catch(() => null);
  return pending.then((result) => {
    // A failed sync is retried on the next call instead of sticking.
    if (!result) pending = null;
    return result;
  });
}
