// How an OPENAI call can search the web, asked at each CALL:
//   { mode: "mcp", authorization }  the account connected Firecrawl by OAuth
//   { mode: "function" }            it has an API key: the browser runs the
//                                   search tool through /api/firecrawl/search
//   409                             neither
//
// "mcp" hands the browser a currently-valid Firecrawl MCP access token (refreshing
// server-side if needed) for use as the `authorization` field of the OpenAI
// Realtime `mcp` tool config.
//
// Exposing this token to the client is the intended OAuth trade: it is
// short-lived (~1h), scoped, and revocable — unlike the raw fc- API key,
// which never leaves the server: a key is only ever answered with "function".

import { requireUser } from "@/lib/auth/require-user";
import { getValidAccessToken } from "@/lib/firecrawl/oauth";
import { resolveKey } from "@/lib/keys/resolve";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(req: Request): Promise<Response> {
  const user = await requireUser(req);
  if (user instanceof Response) return user;
  const token = await getValidAccessToken(user);
  if (!token && (await resolveKey("firecrawl", user))) {
    return Response.json({ mode: "function" }, { headers: { "Cache-Control": "no-store" } });
  }
  if (!token) {
    return Response.json(
      {
        error:
          "Firecrawl is not connected: add a FIRECRAWL key in Settings, or open /api/firecrawl/oauth/start to authorize.",
        connectUrl: "/api/firecrawl/oauth/start",
      },
      { status: 409 },
    );
  }
  return Response.json(
    { mode: "mcp", authorization: token },
    { headers: { "Cache-Control": "no-store" } },
  );
}
