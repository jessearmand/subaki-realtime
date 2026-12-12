// Shared request handling for the /api/conversations routes: which stores are
// configured, body parsing and error mapping. Server-only.

import { ConversationError } from "@/lib/memory/elevenlabs-conversation";
import { requireUser } from "@/lib/auth/require-user";
import { resolveKey } from "@/lib/keys/resolve";
import { archilConfigured } from "@/lib/storage/archil";
import { CursorError, type HistorySources } from "./history";

export function fail(error: string, status: number): Response {
  return Response.json({ error }, { status });
}

export type ParsedRequest =
  | { ok: true; sources: HistorySources; userId: string; body: Record<string, unknown> }
  | { ok: false; response: Response };

/**
 * Check the signed-in user and that some store is configured. The visitor id
 * is the account's (lib/auth/account.ts); a `userId` in the body is ignored.
 */
export async function parseHistoryRequest(req: Request): Promise<ParsedRequest> {
  const user = await requireUser(req);
  if (user instanceof Response) return { ok: false, response: user };
  const [elevenLabsKey, openaiKey] = await Promise.all([
    resolveKey("elevenlabs", user),
    resolveKey("openai", user),
  ]);
  const sources: HistorySources = { elevenLabsKey, liveStore: archilConfigured(), openaiKey };
  if (!sources.elevenLabsKey && !sources.liveStore) {
    return {
      ok: false,
      response: fail("History needs an ElevenLabs key or ARCHIL_API_KEY on the server.", 503),
    };
  }
  let body: Record<string, unknown>;
  try {
    body = (await req.json()) as Record<string, unknown>;
  } catch {
    return { ok: false, response: fail("Invalid JSON body.", 400) };
  }
  return { ok: true, sources, userId: user.visitorId, body };
}

/** Map an upstream failure to a response, keeping 4xx/5xx statuses and defaulting to 502. */
export function upstreamFailure(err: unknown): Response {
  if (err instanceof CursorError) return fail(err.message, 400);
  const status = err instanceof ConversationError ? err.status : 502;
  const message = err instanceof Error ? err.message : "network error";
  return fail(message, status >= 400 && status < 600 ? status : 502);
}
