// Browser side of POST /api/gateway/token: one single-use token per WebSocket.

import { apiFetch, requestFailureCaption } from "@/lib/auth/api-fetch";

/** The token route answered, with a reason worth showing. */
class TokenError extends Error {}

/** A token for the realtime model, or for transcribing with `sttModel`. */
export async function mintGatewayToken(sttModel?: string): Promise<string> {
  const res = await apiFetch("/api/gateway/token", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ sttModel }),
  });
  const data = (await res.json()) as { token?: string; error?: string };
  if (!res.ok || !data.token) throw new TokenError(data.error ?? "token error");
  return data.token;
}

export function tokenFailureCaption(err: unknown): string {
  return err instanceof TokenError
    ? `— ${err.message} —`
    : requestFailureCaption(err, "— could not reach token endpoint —");
}
