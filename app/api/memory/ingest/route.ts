// Post-call ingest: feed a finished ElevenLabs conversation into mem0.
//
// The browser posts the conversation id it captured at connect. The transcript
// itself comes from ElevenLabs (already stored there), not from the browser,
// and the call must belong to the posting visitor: the session is started with
// that `userId`, and ElevenLabs records it on the conversation.
//
// Ingest runs at most once per (visitor, conversation) in this server process.
// The reservation is keyed by both, so a refused request for someone else's call
// can never mark that call as done for its real owner. mem0 also merges facts it
// has already extracted, so a repeat after a server restart is harmless.
//
// The visitor is the signed-in account's, never one from the body. MEM0_API_KEY
// comes from fnox; the ElevenLabs key goes through lib/keys/resolve.ts.

import {
  ConversationError,
  fetchFinishedConversation,
  toMem0Messages,
} from "@/lib/memory/elevenlabs-conversation";
import { requireUser } from "@/lib/auth/require-user";
import { resolveKey } from "@/lib/keys/resolve";
import { isConversationId } from "@/lib/memory/ids";
import { Mem0Error, addMemories, mem0ApiKey } from "@/lib/memory/mem0-rest";
import { LANGS, type Lang } from "@/lib/lang";
import { memoryScope } from "@/lib/memory/scope";
import { agentPersona } from "@/lib/realtime/elevenlabs-agent";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const PERSONA_ID_RE = /^[a-z][a-z0-9-]{0,31}$/;
const ingested = new Set<string>();

interface IngestRequest {
  conversationId?: unknown;
  persona?: unknown;
  lang?: unknown;
}

function fail(error: string, status: number): Response {
  return Response.json({ error }, { status });
}

export async function POST(req: Request): Promise<Response> {
  const user = await requireUser(req);
  if (user instanceof Response) return user;
  const userId = user.visitorId;
  const mem0Key = mem0ApiKey();
  if (!mem0Key) return fail("MEM0_API_KEY is not set on the server.", 503);
  const elevenKey = await resolveKey("elevenlabs", user);
  if (!elevenKey) return fail("No ElevenLabs key for this account.", 503);

  let body: IngestRequest;
  try {
    body = (await req.json()) as IngestRequest;
  } catch {
    return fail("Invalid JSON body.", 400);
  }
  const { conversationId, persona, lang } = body;
  if (!isConversationId(conversationId)) return fail("conversationId is malformed.", 400);
  const personaId = typeof persona === "string" && PERSONA_ID_RE.test(persona) ? persona : "";
  const sessionLang: Lang = LANGS.includes(lang as Lang) ? (lang as Lang) : "en";

  const key = `${userId}:${conversationId}`;
  if (ingested.has(key)) return Response.json({ status: "duplicate" });
  ingested.add(key);

  try {
    const conv = await fetchFinishedConversation(elevenKey, conversationId);
    if (conv.user_id !== userId) {
      ingested.delete(key);
      return fail("conversation does not belong to this visitor.", 403);
    }
    const messages = toMem0Messages(conv);
    if (!messages.some((m) => m.role === "user")) {
      return Response.json({ status: "skipped", reason: "no user turns" });
    }
    // The agent that answered decides whose memory this is; the browser's
    // persona only covers agents the maps don't know.
    const spoken = (conv.agent_id && agentPersona(conv.agent_id)?.personaId) || personaId;
    const event = await addMemories(
      mem0Key,
      memoryScope(userId, spoken),
      messages,
      {
        source: "elevenlabs",
        conversation_id: conversationId,
        agent: conv.agent_name ?? "",
        persona: spoken,
        lang: sessionLang,
      },
      conv.metadata?.start_time_unix_secs,
    );
    return Response.json({ status: "queued", turns: messages.length, event_id: event.event_id });
  } catch (err) {
    // Let a later attempt retry a call that failed upstream.
    ingested.delete(key);
    const status = err instanceof ConversationError || err instanceof Mem0Error ? err.status : 502;
    const message = err instanceof Error ? err.message : "network error";
    return fail(message, status >= 400 && status < 600 ? status : 502);
  }
}
