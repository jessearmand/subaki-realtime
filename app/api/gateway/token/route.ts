// Mints a single-use Vercel AI Gateway client secret, so the browser can open
// the realtime WebSocket without ever seeing AI_GATEWAY_API_KEY. The secret is
// bound to the one model this app calls.
//
// The key is the signed-in user's own (Settings), or for the owner
// AI_GATEWAY_API_KEY from the server's environment (lib/keys/resolve.ts).

import { requireUser } from "@/lib/auth/require-user";
import { missingKeyMessage, resolveKey } from "@/lib/keys/resolve";
import { GATEWAY_REALTIME_MODEL } from "@/lib/realtime/realtime-model-config";

export const runtime = "nodejs";
// Never cache a freshly-minted secret.
export const dynamic = "force-dynamic";

const CLIENT_SECRETS_URL = "https://ai-gateway.vercel.sh/v1/realtime/client-secrets";
const TOKEN_TTL_SECONDS = 300;

export async function POST(req: Request): Promise<Response> {
  const user = await requireUser(req);
  if (user instanceof Response) return user;
  const apiKey = await resolveKey("gateway", user);
  if (!apiKey) {
    return Response.json({ error: missingKeyMessage("gateway", user) }, { status: 500 });
  }

  let upstream: Response;
  try {
    upstream = await fetch(CLIENT_SECRETS_URL, {
      method: "POST",
      headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        model: GATEWAY_REALTIME_MODEL,
        expiresAfterSeconds: TOKEN_TTL_SECONDS,
      }),
      signal: AbortSignal.timeout(10_000),
    });
  } catch (err) {
    const reason = err instanceof Error ? err.message : "network error";
    return Response.json({ error: `Failed to reach AI Gateway: ${reason}` }, { status: 502 });
  }

  const data = (await upstream.json().catch(() => null)) as { token?: unknown } | null;
  if (!upstream.ok) {
    // The gateway's body doesn't contain our key; pass it on for debugging.
    return Response.json(
      { error: "AI Gateway token request failed", status: upstream.status, detail: data },
      { status: 502 },
    );
  }
  if (typeof data?.token !== "string") {
    return Response.json({ error: "AI Gateway returned no token" }, { status: 502 });
  }
  return Response.json({ token: data.token }, { headers: { "Cache-Control": "no-store" } });
}
