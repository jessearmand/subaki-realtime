// Text-to-speech for the VERCEL CASCADE row: one clause in, MP3 bytes out.
//
// POST { text, model, personaId, lang } → Vercel AI Gateway's speech endpoint.
// The model has to be in config/gateway-cascade.json, which also casts the
// voice, so a caller can't spend the key on anything else. The gateway has no
// OpenAI-style speech endpoint: this is the one its own SDK calls.

import { requireUser } from "@/lib/auth/require-user";
import { missingKeyMessage, resolveKey } from "@/lib/keys/resolve";
import type { Lang } from "@/lib/lang";
import { GATEWAY_TTS_MODELS, gatewayTtsVoice } from "@/lib/realtime/gateway-cascade-config";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const SPEECH_URL = "https://ai-gateway.vercel.sh/v4/ai/speech-model";
/** Far above any clause; keeps a stray request from being expensive. */
const MAX_CHARS = 2_000;
const TIMEOUT_MS = 20_000;

interface SpeechRequest {
  text?: unknown;
  model?: unknown;
  personaId?: unknown;
  lang?: unknown;
}

export async function POST(req: Request): Promise<Response> {
  const user = await requireUser(req);
  if (user instanceof Response) return user;
  const body = (await req.json().catch(() => null)) as SpeechRequest | null;
  const text = typeof body?.text === "string" ? body.text.trim() : "";
  if (!text || text.length > MAX_CHARS) {
    return Response.json({ error: `text of 1–${MAX_CHARS} characters required.` }, { status: 400 });
  }
  const lang: Lang = body?.lang === "ja" ? "ja" : "en";
  const personaId = typeof body?.personaId === "string" ? body.personaId : undefined;
  const model = GATEWAY_TTS_MODELS.find((m) => m.id === body?.model);
  const voice = model && gatewayTtsVoice(model, personaId, lang);
  if (!model || !voice) {
    return Response.json({ error: "Unknown speech model for this language." }, { status: 400 });
  }
  const apiKey = await resolveKey("gateway", user);
  if (!apiKey) {
    return Response.json({ error: missingKeyMessage("gateway", user) }, { status: 500 });
  }

  const speak = () =>
    fetch(SPEECH_URL, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/json",
        "ai-gateway-protocol-version": "0.0.1",
        "ai-speech-model-specification-version": "4",
        "ai-model-id": model.id,
      },
      body: JSON.stringify({
        text,
        voice,
        outputFormat: "mp3",
        ...(model.sendLanguage && { language: lang }),
      }),
      signal: AbortSignal.any([req.signal, AbortSignal.timeout(TIMEOUT_MS)]),
    });

  let upstream: Response;
  let data: { audio?: unknown; error?: unknown } | null;
  try {
    upstream = await speak();
    // A maker's brief outage would drop a clause out of the reply; ask once more.
    if (upstream.status >= 500) {
      await upstream.body?.cancel();
      upstream = await speak();
    }
    data = (await upstream.json().catch(() => null)) as typeof data;
  } catch (err) {
    const reason = err instanceof Error ? err.message : "network error";
    return Response.json({ error: `Failed to reach AI Gateway: ${reason}` }, { status: 502 });
  }
  if (!upstream.ok || typeof data?.audio !== "string") {
    return Response.json(
      { error: "AI Gateway speech request failed", status: upstream.status, detail: data?.error },
      { status: 502 },
    );
  }
  return new Response(Buffer.from(data.audio, "base64"), {
    headers: { "Content-Type": "audio/mpeg", "Cache-Control": "no-store" },
  });
}
