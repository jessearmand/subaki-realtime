// The Vercel AI Gateway's normalized realtime protocol, as far as this app
// speaks it. The gateway maps these events to each provider's own, so another
// turn-based model needs a new id in config/realtime-models.json, not a new
// parser. (GPT-Live is a different protocol on a different endpoint.)
//
// Written against @ai-sdk/gateway 4.0.181, which does no more than pass these
// events through; that is why the SDK isn't a dependency.

const REALTIME_URL = "wss://ai-gateway.vercel.sh/v4/ai/realtime-model";

/** PCM16 mono, both ways. */
export const GATEWAY_SAMPLE_RATE = 24_000;

export function gatewayRealtimeUrl(model: string): string {
  return `${REALTIME_URL}?ai-model-id=${encodeURIComponent(model)}`;
}

/** A browser can't set headers on a WebSocket, so the token rides the subprotocol. */
export function gatewayProtocols(token: string): string[] {
  return ["ai-gateway-realtime.v1", `ai-gateway-auth.${token}`];
}

/** The server events the session acts on; the gateway sends more. */
export interface GatewayServerEvent {
  type: string;
  responseId?: string;
  itemId?: string;
  delta?: string;
  transcript?: string;
  callId?: string;
  name?: string;
  arguments?: string;
  message?: string;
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

/**
 * The transcript without the delivery tags ElevenLabs' models write for their
 * own voice ("[calm] Hello"). They are performed, not spoken. A tag still
 * arriving at the end of a streamed transcript is held back too.
 */
export function withoutDeliveryTags(transcript: string): string {
  return transcript
    .replace(/\[[^\]]*\]\s*/g, "")
    .replace(/\[[^\]]*$/, "")
    .trimStart();
}
