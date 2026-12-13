// Browser calls to the conversation history routes. Unlike memory recall these
// are user-initiated reads, so failures surface (as HistoryError, or
// SignInExpiredError) instead of
// being swallowed.

import { SignInExpiredError, apiFetch } from "@/lib/auth/api-fetch";
import type { ConversationDetail, ConversationPage } from "./types";

export class HistoryError extends Error {
  constructor(
    message: string,
    /** HTTP status; 0 for a network failure. 503 means the server has no ElevenLabs key. */
    readonly status: number,
  ) {
    super(message);
  }
}

async function post<T>(path: string, body: unknown, signal?: AbortSignal): Promise<T> {
  let res: Response;
  try {
    res = await apiFetch(path, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
      signal,
    });
  } catch (err) {
    if (err instanceof DOMException && err.name === "AbortError") throw err;
    if (err instanceof SignInExpiredError) throw err;
    throw new HistoryError("network error", 0);
  }
  const data = (await res.json().catch(() => ({}))) as { error?: string };
  if (!res.ok) throw new HistoryError(data.error ?? `HTTP ${res.status}`, res.status);
  return data as T;
}

// The server files history under the signed-in account's visitor id, so the
// requests carry no id of their own.

export function fetchConversationPage(
  cursor?: string | null,
  signal?: AbortSignal,
): Promise<ConversationPage> {
  return post("/api/conversations", cursor ? { cursor } : {}, signal);
}

export function fetchConversationDetail(
  id: string,
  signal?: AbortSignal,
): Promise<ConversationDetail> {
  return post(`/api/conversations/${encodeURIComponent(id)}`, {}, signal);
}
