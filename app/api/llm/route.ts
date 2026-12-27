// Server-side LM stage for the STT → LM → TTS cascade engine.
//
// Streams an OpenAI-compatible chat completion from a backend chosen per request,
// so the cascade can swap LMs without the browser ever seeing a key. Backends and
// their URL + secret env key are defined in `config/lm-models.json` (the model
// catalog) — add one there, not here. The upstream SSE body is piped straight back
// to the client, which reads the `data: {...}` deltas. Reasoning models stream
// chain-of-thought in a separate field and emit no spoken `content` until thinking
// ends, so for backends with `supportsThinking` we send
// `chat_template_kwargs.enable_thinking:false` by default.
//
// The secret named by each backend's `envKey` (HF_TOKEN / MISTRAL_API_KEY / …)
// is the user's own key from Settings, or for the owner the fnox value
// (lib/keys/resolve.ts). A backend with an empty
// `envKey` is keyless (local llama-server via `mise run lm-local`) — no
// Authorization header is sent.
//
// With `webSearch`, a backend that takes tools (`supportsTools`) and a caller
// with Firecrawl access, the LM can search the web mid-turn (chat-search.ts).

import { requireUser } from "@/lib/auth/require-user";
import { missingEnvKeyMessage, resolveEnvKey } from "@/lib/keys/resolve";
import { formatResults, searchAccess, searchWeb } from "@/lib/firecrawl/search";
import { SEARCH_CHAT_TOOL, streamSearchTurn, type ChatMessage } from "@/lib/realtime/chat-search";
import type { Lang } from "@/lib/lang";
import { DEFAULT_LM_MODEL, lmExtraBody, resolveLmBackend } from "@/lib/realtime/lm-config";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

interface LlmRequest {
  /** Backend id from the catalog (a key of `backends` in config/lm-models.json). */
  backend?: string;
  model?: string;
  messages?: Array<{ role: string; content: string }>;
  maxTokens?: number;
  temperature?: number;
  enableThinking?: boolean;
  /** The search.web tool is on. */
  webSearch?: boolean;
  /** Session language, for the web search. English unless "ja". */
  lang?: string;
}

export async function POST(req: Request): Promise<Response> {
  const user = await requireUser(req);
  if (user instanceof Response) return user;
  let body: LlmRequest;
  try {
    body = (await req.json()) as LlmRequest;
  } catch {
    return Response.json({ error: "Invalid JSON body." }, { status: 400 });
  }

  const backendId = body.backend ?? DEFAULT_LM_MODEL.backend;
  const backend = resolveLmBackend(backendId);
  if (!backend) {
    return Response.json(
      { error: `Unknown LM backend "${backendId}" (define it in config/lm-models.json).` },
      { status: 400 },
    );
  }
  // An empty envKey marks a keyless backend (local llama-server / mlx_lm.server);
  // only fail when the catalog names a secret that isn't actually set.
  const apiKey = backend.envKey ? await resolveEnvKey(backend.envKey, user) : undefined;
  if (backend.envKey && !apiKey) {
    return Response.json({ error: missingEnvKeyMessage(backend.envKey, user) }, { status: 500 });
  }
  if (!body.model || !Array.isArray(body.messages) || body.messages.length === 0) {
    return Response.json({ error: "model and messages are required." }, { status: 400 });
  }

  // Backend- and model-specific dialect fields (e.g. reasoning_effort) come first so
  // the core request fields below can never be overridden by catalog data.
  const upstreamBody: Record<string, unknown> = {
    ...lmExtraBody(backendId, body.model),
    model: body.model,
    messages: body.messages,
    stream: true,
    max_tokens: body.maxTokens ?? 256,
    temperature: body.temperature ?? 0.7,
  };
  // Reasoning models toggle chain-of-thought via chat_template_kwargs (ignored by
  // non-reasoning models). APIs that reject unknown fields (e.g. Mistral, 422) set
  // supportsThinking:false in the catalog, so we only send it where it's accepted.
  if (backend.supportsThinking) {
    upstreamBody.chat_template_kwargs = { enable_thinking: body.enableThinking ?? false };
  }

  const ask = (extra: Record<string, unknown> = {}) =>
    fetch(backend.url, {
      method: "POST",
      headers: {
        ...(apiKey ? { Authorization: `Bearer ${apiKey}` } : {}),
        "Content-Type": "application/json",
        Accept: "text/event-stream",
      },
      body: JSON.stringify({ ...upstreamBody, ...extra }),
      signal: req.signal,
    });

  const access = body.webSearch === true && backend.supportsTools ? await searchAccess(user) : null;
  const tools = [SEARCH_CHAT_TOOL];
  const lang: Lang = body.lang === "ja" ? "ja" : "en";

  let upstream: Response;
  let searching = !!access;
  try {
    upstream = await ask(access ? { tools, tool_choice: "auto" } : {});
    // The HF router can pick a provider that takes no tools. Talking matters
    // more than searching, so try once more without them.
    if (access && (upstream.status === 400 || upstream.status === 422)) {
      await upstream.body?.cancel();
      searching = false;
      upstream = await ask();
    }
  } catch (err) {
    return Response.json(
      {
        error: `Failed to reach ${backendId}: ${err instanceof Error ? err.message : "network error"}`,
      },
      { status: 502 },
    );
  }

  if (!upstream.ok || !upstream.body) {
    const detail = await upstream.text().catch(() => "");
    return Response.json(
      { error: `${backendId} chat completion failed`, status: upstream.status, detail },
      { status: 502 },
    );
  }

  // Without search, pipe the upstream SSE straight to the client.
  const stream =
    access && searching
      ? streamSearchTurn({
          first: upstream.body,
          messages: body.messages,
          search: async (query) => formatResults(await searchWeb(access, query, lang, req.signal)),
          followUp: async (messages: ChatMessage[]) => {
            // The tools stay listed, since the messages now refer to one.
            const res = await ask({ messages, tools, tool_choice: "none" });
            if (!res.ok || !res.body) {
              throw new Error(`${backendId} chat completion failed (${res.status})`);
            }
            return res.body;
          },
        })
      : upstream.body;
  return new Response(stream, {
    status: 200,
    headers: {
      "Content-Type": "text/event-stream; charset=utf-8",
      "Cache-Control": "no-store",
      Connection: "keep-alive",
    },
  });
}
