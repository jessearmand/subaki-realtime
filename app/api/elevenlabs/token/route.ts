// Mints a WebRTC conversation token for one ElevenLabs agent, so a call starts
// only for a signed-in user. Once the agents have `enable_auth: true`
// (scripts/elevenlabs/gen-agent-configs.ts), an agent id alone no longer opens
// a call.
//
// POST { personaId, lang } → { token, userId }
//   The agent is picked here from the persona and language, never taken from
//   the body. `userId` is the account's visitor id: the browser passes it to
//   startSession, so the stored conversation is filed under it (history and
//   the ingest ownership check read it back).

import { requireUser } from "@/lib/auth/require-user";
import { missingKeyMessage, resolveKey } from "@/lib/keys/resolve";
import { LANGS, type Lang } from "@/lib/lang";
import { resolveElevenLabsAgentId } from "@/lib/realtime/elevenlabs-agent";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const TOKEN_URL = "https://api.elevenlabs.io/v1/convai/conversation/token";
const PERSONA_ID_RE = /^[a-z][a-z0-9-]{0,31}$/;

export async function POST(req: Request): Promise<Response> {
  const user = await requireUser(req);
  if (user instanceof Response) return user;

  let body: { personaId?: unknown; lang?: unknown };
  try {
    body = (await req.json()) as typeof body;
  } catch {
    return Response.json({ error: "Invalid JSON body." }, { status: 400 });
  }
  const personaId =
    typeof body.personaId === "string" && PERSONA_ID_RE.test(body.personaId)
      ? body.personaId
      : undefined;
  const lang: Lang = LANGS.includes(body.lang as Lang) ? (body.lang as Lang) : "en";
  const agentId = resolveElevenLabsAgentId(personaId, lang);
  if (!agentId) {
    return Response.json({ error: "No ElevenLabs agent for this persona." }, { status: 400 });
  }

  const apiKey = await resolveKey("elevenlabs", user);
  if (!apiKey) {
    return Response.json({ error: missingKeyMessage("elevenlabs", user) }, { status: 503 });
  }

  let upstream: Response;
  try {
    upstream = await fetch(`${TOKEN_URL}?agent_id=${encodeURIComponent(agentId)}`, {
      headers: { "xi-api-key": apiKey },
    });
  } catch (err) {
    return Response.json(
      {
        error: `Failed to reach ElevenLabs: ${err instanceof Error ? err.message : "network error"}`,
      },
      { status: 502 },
    );
  }
  if (!upstream.ok) {
    const detail = (await upstream.text().catch(() => "")).slice(0, 300);
    console.warn(`[elevenlabs] token mint failed (${upstream.status}): ${detail}`);
    return Response.json(
      { error: `ElevenLabs token request failed (HTTP ${upstream.status})` },
      { status: 502 },
    );
  }
  const data = (await upstream.json().catch(() => null)) as { token?: unknown } | null;
  if (typeof data?.token !== "string" || !data.token) {
    return Response.json({ error: "ElevenLabs returned no token." }, { status: 502 });
  }
  return Response.json(
    { token: data.token, userId: user.visitorId },
    { headers: { "Cache-Control": "no-store" } },
  );
}
