// Browser side of POST /api/elevenlabs/token: a short-lived WebRTC token for
// the persona's agent, minted for the signed-in user.

import { apiFetch, requestFailureCaption } from "@/lib/auth/api-fetch";
import { syncAccount } from "@/lib/auth/client";
import type { Lang } from "@/lib/lang";

export type ElevenLabsStart =
  | { ok: true; conversationToken: string; userId: string }
  /** The server has no ElevenLabs key: a public agent can still take its id alone. */
  | { ok: false; noKey: true }
  | { ok: false; noKey: false; caption: string };

export async function mintElevenLabsToken(
  personaId: string | undefined,
  lang: Lang,
): Promise<ElevenLabsStart> {
  // A first sign-in may still be giving the account this browser's id, and the
  // token route files the call under the account's id.
  await syncAccount();
  let res: Response;
  try {
    res = await apiFetch("/api/elevenlabs/token", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ personaId, lang }),
    });
  } catch (err) {
    const caption = requestFailureCaption(err, "— could not reach token endpoint —");
    return { ok: false, noKey: false, caption };
  }
  const data = (await res.json().catch(() => ({}))) as {
    token?: unknown;
    userId?: unknown;
    error?: unknown;
  };
  if (res.ok && typeof data.token === "string" && typeof data.userId === "string") {
    return { ok: true, conversationToken: data.token, userId: data.userId };
  }
  if (res.status === 503 && typeof data.error === "string" && /key/i.test(data.error)) {
    return { ok: false, noKey: true };
  }
  const reason = typeof data.error === "string" ? data.error : `token error ${res.status}`;
  return { ok: false, noKey: false, caption: `— ${reason} —` };
}
