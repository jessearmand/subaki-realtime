// The Vercel AI Gateway's WebSocket protocols, as far as this app speaks them:
// realtime (speech-to-speech) and streaming transcription. The gateway maps its
// events to each maker's own.
//
// Written against @ai-sdk/gateway 4.0.181, which does no more than pass these
// events through; that is why the SDK isn't a dependency.

import type { Lang } from "@/lib/lang";
import type { GatewaySttModel } from "./gateway-cascade-config";

const BASE_URL = "wss://ai-gateway.vercel.sh/v4/ai";

/** PCM16 mono, both ways. */
export const GATEWAY_SAMPLE_RATE = 24_000;

export function gatewayRealtimeUrl(model: string): string {
  return `${BASE_URL}/realtime-model?ai-model-id=${encodeURIComponent(model)}`;
}

export function gatewayTranscriptionUrl(model: string): string {
  return `${BASE_URL}/transcription-model?ai-model-id=${encodeURIComponent(model)}`;
}

/** A browser can't set headers on a WebSocket, so the token rides a subprotocol. */
export function gatewayProtocols(kind: "realtime" | "transcription", token: string): string[] {
  return [`ai-gateway-${kind}.v1`, `ai-gateway-auth.${token}`];
}

/** The first frame of a transcription. Raw PCM16 follows as binary frames. */
export function transcriptionStart(model: GatewaySttModel, lang: Lang) {
  return {
    type: "transcription-stream.start",
    inputAudioFormat: { type: "audio/pcm", rate: GATEWAY_SAMPLE_RATE },
    ...(model.languageHint && {
      providerOptions: { deepgram: { streaming: { languageHints: [lang] } } },
    }),
  };
}

/**
 * Muse refuses more than 1,024 tokens in one `context-append`, but takes several.
 * Japanese can come close to a token per character, so this stays under that.
 */
const MAX_CONTEXT_CHARS = 800;

/** Cut text into pieces that each fit one `context-append`, at line ends if possible. */
export function splitContext(text: string): string[] {
  const parts: string[] = [];
  let rest = text;
  while (rest.length > MAX_CONTEXT_CHARS) {
    const lineEnd = rest.lastIndexOf("\n", MAX_CONTEXT_CHARS - 1) + 1;
    const cut = lineEnd || MAX_CONTEXT_CHARS;
    parts.push(rest.slice(0, cut));
    rest = rest.slice(cut);
  }
  return [...parts, rest];
}

/** The server events the sessions act on; the gateway sends more. */
export interface GatewayServerEvent {
  type: string;
  responseId?: string;
  itemId?: string;
  delta?: string;
  transcript?: string;
  /** `response-done`: "completed", or "cancelled" when the visitor cut in. */
  status?: string;
  delegationId?: string;
  message?: string;
  /** Transcription: the words of a partial or final transcript. */
  text?: string;
  error?: { message?: string };
}

export function parseGatewayEvent(data: unknown): GatewayServerEvent | null {
  if (typeof data !== "string") return null;
  try {
    const event: unknown = JSON.parse(data);
    const type = (event as { type?: unknown } | null)?.type;
    return typeof type === "string" ? (event as GatewayServerEvent) : null;
  } catch {
    return null;
  }
}

export function gatewayErrorMessage(event: GatewayServerEvent): string {
  return event.message ?? event.error?.message ?? "AI Gateway error";
}
