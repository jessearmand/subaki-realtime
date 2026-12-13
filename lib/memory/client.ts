// Browser call to the memory recall route. The server files memory under the
// signed-in account's visitor id; the `userId` sent is ignored there. Recall may
// never break or delay a call: it resolves to [] on any failure or timeout.
// Saving a finished call is ingest-queue.ts.

import { apiFetch } from "@/lib/auth/api-fetch";

const RECALL_TIMEOUT_MS = 5000;

export async function recallMemories(userId: string, persona?: string): Promise<string[]> {
  try {
    const res = await apiFetch("/api/memory/recall", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ userId, persona }),
      signal: AbortSignal.timeout(RECALL_TIMEOUT_MS),
    });
    if (!res.ok) return [];
    const data = (await res.json()) as { memories?: unknown };
    return Array.isArray(data.memories)
      ? data.memories.filter((m): m is string => typeof m === "string" && m.length > 0)
      : [];
  } catch {
    return [];
  }
}
