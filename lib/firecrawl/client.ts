// Browser side of POST /api/firecrawl/search, for the engines whose tool calls
// arrive in the browser (OPENAI's function tool, the ElevenLabs client tool).

import { apiFetch } from "@/lib/auth/api-fetch";
import type { Lang } from "@/lib/lang";
import { SEARCH_UNAVAILABLE, searchQueryFrom } from "./config";

/**
 * Run a `web_search` call and return what the model should read. Never throws:
 * an unanswered tool call would leave the agent silent, so a failure is
 * answered too.
 */
export async function runWebSearch(args: unknown, lang: Lang): Promise<string> {
  const query = searchQueryFrom(args);
  if (!query) return SEARCH_UNAVAILABLE;
  try {
    const res = await apiFetch("/api/firecrawl/search", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ query, lang }),
      signal: AbortSignal.timeout(15_000),
    });
    if (!res.ok) return SEARCH_UNAVAILABLE;
    const data = (await res.json()) as { output?: unknown };
    return typeof data.output === "string" ? data.output : SEARCH_UNAVAILABLE;
  } catch {
    return SEARCH_UNAVAILABLE;
  }
}
