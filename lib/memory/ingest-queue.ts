// Finished calls still to be saved to memory, kept in localStorage until the
// server has answered for them.
//
// The ingest goes out at hangup, when the sign-in may have expired during the
// call (the call itself never touches our server) or the network may be gone.
// An entry is written before its request and removed by the answer, so a lost
// one is sent again after the next sign-in (app-shell.tsx) or the next ingest
// that gets through. A repeat is harmless: the route answers "duplicate", and
// mem0 merges facts it already has.

import { SignInExpiredError, apiFetch } from "@/lib/auth/api-fetch";
import type { Lang } from "@/lib/lang";
import { getMemoryUserId } from "./user-id";

export interface IngestTarget {
  userId: string;
  conversationId: string;
  persona?: string;
  lang: Lang;
}

interface QueuedIngest extends IngestTarget {
  /** When the call ended (ms). */
  at: number;
  /** Times the server answered with a failure that may pass. */
  attempts: number;
}

const KEY = "tsubaki.memory-ingest";
const MAX_ENTRIES = 20;
const MAX_ATTEMPTS = 5;
const MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000;

// Requests this page has open: a flush must not send those a second time.
const inFlight = new Set<string>();

function isQueued(v: unknown): v is QueuedIngest {
  const e = v as Partial<QueuedIngest> | null;
  return (
    typeof e?.conversationId === "string" &&
    typeof e.userId === "string" &&
    typeof e.at === "number" &&
    typeof e.attempts === "number"
  );
}

function read(): QueuedIngest[] {
  try {
    const saved: unknown = JSON.parse(localStorage.getItem(KEY) ?? "[]");
    if (!Array.isArray(saved)) return [];
    return saved.filter(isQueued).filter((e) => Date.now() - e.at < MAX_AGE_MS);
  } catch {
    return [];
  }
}

function write(entries: QueuedIngest[]): void {
  try {
    if (entries.length) localStorage.setItem(KEY, JSON.stringify(entries.slice(-MAX_ENTRIES)));
    else localStorage.removeItem(KEY);
  } catch {
    // Storage blocked or full: this ingest gets its one request and no retry.
  }
}

// Each change re-reads storage, so another tab's entries are kept.
function remove(id: string): void {
  write(read().filter((e) => e.conversationId !== id));
}

function countFailure(id: string): void {
  write(
    read()
      .map((e) => (e.conversationId === id ? { ...e, attempts: e.attempts + 1 } : e))
      .filter((e) => e.attempts < MAX_ATTEMPTS),
  );
}

/** Send one ingest. False when no request can get through now (signed out, offline). */
async function send(target: IngestTarget): Promise<boolean> {
  const { userId, conversationId, persona, lang } = target;
  if (inFlight.has(conversationId)) return true;
  inFlight.add(conversationId);
  try {
    // keepalive lets the request outlive a tab close right after hangup.
    const res = await apiFetch("/api/memory/ingest", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ userId, conversationId, persona, lang }),
      keepalive: true,
    });
    // 400 and 403 (malformed, someone else's call) never change; the rest may.
    if (res.ok || res.status === 400 || res.status === 403) remove(conversationId);
    else countFailure(conversationId);
    return true;
  } catch (err) {
    if (!(err instanceof SignInExpiredError)) {
      console.warn("[memory] ingest not sent; it will be retried.");
    }
    return false;
  } finally {
    inFlight.delete(conversationId);
  }
}

/** Send what earlier calls left behind. Only this visitor's: the browser may be shared. */
export async function flushIngests(): Promise<void> {
  const userId = getMemoryUserId();
  for (const entry of read()) {
    if (entry.userId !== userId || inFlight.has(entry.conversationId)) continue;
    if (!(await send(entry))) return;
  }
}

/** A call just ended: save it to memory, now or after the next sign-in. Never throws. */
export async function queueIngest(target: IngestTarget): Promise<void> {
  // The call may have begun under the id this browser had before the account's
  // was known; by its end the account's is in place, and the call is under it.
  const entry = { ...target, userId: getMemoryUserId() };
  write([
    ...read().filter((e) => e.conversationId !== entry.conversationId),
    { ...entry, at: Date.now(), attempts: 0 },
  ]);
  if (await send(entry)) await flushIngests();
}
