// Mints a short-lived Gemini Live ephemeral auth token server-side so the
// browser can open a WebSocket to Google WITHOUT ever seeing GEMINI_API_KEY.
//
// Flow: client POSTs here → we POST the v1beta auth-token service with the
// secret key → return { token }. The browser then connects with
//   wss://…/v1beta.GenerativeService.BidiGenerateContentConstrained?access_token=<token>
//
// Plain REST, like the xAI/OpenAI mint routes. The token is UNCONSTRAINED (no
// bidiGenerateContentSetup): persona config stays client-side in
// lib/realtime/gemini-agent.ts, mirroring the xAI engine. Constraining it would
// mean editing this route whenever the setup payload changes (tools, model).
//
// The key is the signed-in user's own (Settings), or for the owner
// GEMINI_API_KEY from fnox (lib/keys/resolve.ts).

import { requireUser } from "@/lib/auth/require-user";
import { missingKeyMessage, resolveKey } from "@/lib/keys/resolve";

export const runtime = "nodejs";
// Never cache a freshly-minted token.
export const dynamic = "force-dynamic";

const AUTH_TOKENS_URL = "https://generativelanguage.googleapis.com/v1beta/auth_tokens";
// Single-use token: one CALL press = one mint = one Live session.
const TOKEN_TTL_MINUTES = 30;
const NEW_SESSION_WINDOW_MINUTES = 1;

/** The token's `name` is the credential; anything else means the mint failed. */
function tokenName(body: string): string | null {
  try {
    const parsed: unknown = JSON.parse(body);
    const name = (parsed as { name?: unknown } | null)?.name;
    return typeof name === "string" && name ? name : null;
  } catch {
    return null;
  }
}

/** Google's error envelope is `{ error: { code, message, status } }`; keep the message short for a caption. */
function googleErrorMessage(body: string): string | null {
  try {
    const parsed: unknown = JSON.parse(body);
    const message = (parsed as { error?: { message?: unknown } } | null)?.error?.message;
    return typeof message === "string" && message ? message.slice(0, 160) : null;
  } catch {
    return null;
  }
}

export async function POST(req: Request): Promise<Response> {
  const user = await requireUser(req);
  if (user instanceof Response) return user;
  const apiKey = await resolveKey("gemini", user);
  if (!apiKey) {
    // Do not echo any key material; just say it's unset.
    return Response.json({ error: missingKeyMessage("gemini", user) }, { status: 500 });
  }

  const now = Date.now();
  let upstream: Response;
  try {
    upstream = await fetch(AUTH_TOKENS_URL, {
      method: "POST",
      headers: { "x-goog-api-key": apiKey, "Content-Type": "application/json" },
      body: JSON.stringify({
        uses: 1,
        expireTime: new Date(now + TOKEN_TTL_MINUTES * 60_000).toISOString(),
        newSessionExpireTime: new Date(now + NEW_SESSION_WINDOW_MINUTES * 60_000).toISOString(),
      }),
    });
  } catch (err) {
    return Response.json(
      { error: `Failed to reach Gemini: ${err instanceof Error ? err.message : "network error"}` },
      { status: 502 },
    );
  }

  const text = await upstream.text();
  if (!upstream.ok) {
    // Google's message goes into `error`, which the client shows as the call
    // caption. The raw body stays server-side: it can name the Cloud project,
    // quotas and restricted services, and the client never reads it.
    const reason = googleErrorMessage(text);
    return Response.json(
      {
        error: `Gemini auth-token mint failed (HTTP ${upstream.status}${reason ? `: ${reason}` : ""})`,
        status: upstream.status,
      },
      { status: 502 },
    );
  }

  const token = tokenName(text);
  if (!token) {
    return Response.json({ error: "Gemini returned a token without a name." }, { status: 502 });
  }
  return Response.json({ token }, { headers: { "Cache-Control": "no-store" } });
}
