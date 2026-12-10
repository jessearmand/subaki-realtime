// Server-only: small JSON records on the Archil disk, one per signed-in user.
//
//   <root>/accounts/<hash>.json   the account (lib/auth/account.ts)
//   <root>/keys/<hash>.json       sealed provider keys (lib/keys/store.ts)
//   <root>/visitors/<hash>.json   which account a visitor id belongs to
//
// <hash> is a SHA-256 of the user's record id, so no name, email or Access
// subject reaches the disk. Without ARCHIL_API_KEY the records live in this
// process only, which is enough for `next dev` but forgets on restart.

import { createHash } from "node:crypto";
import { ARCHIL_ROOT, archilConfigured, archilDisk, isNotFound } from "./archil";

export type RecordKind = "accounts" | "keys" | "visitors";

const memory = new Map<string, string>();

export function recordHash(recordId: string): string {
  return createHash("sha256").update(`tsubaki:${recordId}`).digest("hex").slice(0, 40);
}

const recordKey = (kind: RecordKind, recordId: string) =>
  `${ARCHIL_ROOT}/${kind}/${recordHash(recordId)}.json`;

/** True when records survive a restart (they are on the Archil disk). */
export function recordsDurable(): boolean {
  return archilConfigured();
}

export async function readRecord<T>(kind: RecordKind, recordId: string): Promise<T | null> {
  const key = recordKey(kind, recordId);
  if (!archilConfigured()) {
    const text = memory.get(key);
    return text ? (JSON.parse(text) as T) : null;
  }
  const disk = await archilDisk();
  try {
    const bytes = await disk.getObject(key);
    return JSON.parse(new TextDecoder().decode(bytes)) as T;
  } catch (err) {
    if (isNotFound(err)) return null;
    throw err;
  }
}

const locks = new Map<string, Promise<unknown>>();

/**
 * Run `fn` after every earlier `withRecordLock` call on the same record has
 * finished, so a read-change-write in this process never drops another one's
 * change. Only the Next server writes records; the STT proxy only reads.
 */
export function withRecordLock<T>(
  kind: RecordKind,
  recordId: string,
  fn: () => Promise<T>,
): Promise<T> {
  const key = `${kind}:${recordId}`;
  const run = (locks.get(key) ?? Promise.resolve()).catch(() => undefined).then(fn);
  const settled = run.catch(() => undefined);
  locks.set(key, settled);
  void settled.then(() => {
    if (locks.get(key) === settled) locks.delete(key);
  });
  return run;
}

export async function writeRecord<T = unknown>(
  kind: RecordKind,
  recordId: string,
  value: T,
): Promise<void> {
  const key = recordKey(kind, recordId);
  const text = JSON.stringify(value);
  if (!archilConfigured()) {
    memory.set(key, text);
    return;
  }
  const disk = await archilDisk();
  await disk.putObject(key, text, "application/json");
}
