// Runs one web search for a voice model that asked for it, with the caller's
// own Firecrawl access (lib/firecrawl/search.ts).
//
// POST { query, lang } → { output }   output is the text the model reads.
// 409: no Firecrawl key and no Firecrawl connection.

import { requireUser } from "@/lib/auth/require-user";
import { searchQueryFrom } from "@/lib/firecrawl/config";
import { formatResults, searchAccess, searchWeb } from "@/lib/firecrawl/search";
import { missingKeyMessage } from "@/lib/keys/resolve";
import { LANGS, type Lang } from "@/lib/lang";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(req: Request): Promise<Response> {
  const user = await requireUser(req);
  if (user instanceof Response) return user;
  const body = (await req.json().catch(() => null)) as { lang?: unknown } | null;
  const query = searchQueryFrom(body);
  if (!query) return Response.json({ error: "A query is required." }, { status: 400 });
  const lang: Lang = LANGS.includes(body?.lang as Lang) ? (body?.lang as Lang) : "en";

  const access = await searchAccess(user);
  if (!access) {
    return Response.json({ error: missingKeyMessage("firecrawl", user) }, { status: 409 });
  }
  try {
    const results = await searchWeb(access, query, lang, req.signal);
    return Response.json(
      { output: formatResults(results) },
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch (err) {
    // The query is the visitor's words: log the reason only.
    console.warn("[firecrawl] search failed:", err instanceof Error ? err.message : "error");
    return Response.json({ error: "The web search failed." }, { status: 502 });
  }
}
