// Server-only: the encrypted key store, one record per account (records.ts).
//
// Each value is sealed (crypto.ts) before it is written and opened only in
// this process; the record on the disk holds ciphertext and dates. Values are
// provider API keys (ProviderId) and the Firecrawl OAuth state, which rotates
// on each refresh.
//
// Reads are cached for a short while, so a key saved by the Next server
// reaches the STT proxy (a separate process) within CACHE_MS.

import { readRecord, withRecordLock, writeRecord } from "@/lib/storage/records";
import { masterKey, open, seal, type Sealed } from "./crypto";
import type { ProviderId } from "./providers";

export type SecretName = ProviderId | "firecrawl-oauth";

interface StoredSecret extends Sealed {
  /** Unix ms. */
  updatedAt: number;
}

interface KeyRecord {
  v: 1;
  secrets: Partial<Record<SecretName, StoredSecret>>;
}

const CACHE_MS = 30_000;
const cache = new Map<string, { record: KeyRecord; at: number }>();

const context = (recordId: string, name: SecretName) => `${recordId}:${name}`;

/** Keys can be saved only with a master key; without one the store reads as empty. */
export function keyStoreWritable(): boolean {
  return masterKey() !== null;
}

async function load(recordId: string): Promise<KeyRecord> {
  const hit = cache.get(recordId);
  if (hit && Date.now() - hit.at < CACHE_MS) return hit.record;
  const record = (await readRecord<KeyRecord>("keys", recordId)) ?? { v: 1, secrets: {} };
  cache.set(recordId, { record, at: Date.now() });
  return record;
}

/** The decrypted value, or undefined if none is saved or it can't be opened. */
export async function readSecret(recordId: string, name: SecretName): Promise<string | undefined> {
  const key = masterKey();
  if (!key) return undefined;
  let record: KeyRecord;
  try {
    record = await load(recordId);
  } catch (err) {
    // A store outage must not take calls down: the owner still has fnox keys.
    console.warn("[keys] store read failed:", err instanceof Error ? err.message : err);
    return undefined;
  }
  const stored = record.secrets[name];
  if (!stored) return undefined;
  const plain = open(stored, context(recordId, name), key);
  if (plain === null) console.warn(`[keys] ${name} could not be opened (master key changed?)`);
  return plain ?? undefined;
}

/** When each saved value was last written. */
export async function secretDates(recordId: string): Promise<Partial<Record<SecretName, number>>> {
  if (!keyStoreWritable()) return {};
  const record = await load(recordId);
  const dates: Partial<Record<SecretName, number>> = {};
  for (const [name, stored] of Object.entries(record.secrets) as [SecretName, StoredSecret][]) {
    dates[name] = stored.updatedAt;
  }
  return dates;
}

/** Save a value, or remove it with null. Throws without a master key. */
export async function writeSecret(
  recordId: string,
  name: SecretName,
  plain: string | null,
): Promise<number | undefined> {
  const key = masterKey();
  if (!key) throw new Error("TSUBAKI_MASTER_KEY is not set on the server.");
  // One write at a time per record: a Firecrawl refresh and a Settings save
  // would otherwise each write back a record without the other's change.
  return withRecordLock("keys", recordId, () => writeLocked(recordId, name, plain, key));
}

async function writeLocked(
  recordId: string,
  name: SecretName,
  plain: string | null,
  key: Buffer,
): Promise<number | undefined> {
  // Read through to the disk, not the cache.
  cache.delete(recordId);
  const record = await load(recordId);
  const secrets = { ...record.secrets };
  let updatedAt: number | undefined;
  if (plain === null) {
    delete secrets[name];
  } else {
    updatedAt = Date.now();
    secrets[name] = { ...seal(plain, context(recordId, name), key), updatedAt };
  }
  const next: KeyRecord = { v: 1, secrets };
  await writeRecord("keys", recordId, next);
  cache.set(recordId, { record: next, at: Date.now() });
  return updatedAt;
}
