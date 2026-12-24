// Isomorphic Firecrawl constants — importable from BOTH the client graph
// (openai-agent.ts, bundled into the browser) and server-only modules
// (lib/firecrawl/oauth.ts, which pulls in node:fs/node:crypto and must never
// reach a client bundle). Keep this file free of any imports.

/**
 * Firecrawl's keyless MCP endpoint. Single source of truth for two values that
 * MUST stay identical: the RFC 8707 `resource` the OAuth token is scoped to
 * (oauth.ts) and the `server_url` that token is presented to in the Realtime
 * MCP tool config (openai-agent.ts). If they drifted, the session would offer
 * a token whose audience doesn't match the server — a failure TypeScript
 * can't catch since both are plain strings.
 */
export const FIRECRAWL_MCP_URL = "https://mcp.firecrawl.dev/v2/mcp";

// ── The app's own search tool ────────────────────────────────────────────────
//
// What a voice model with no web search of its own is offered: one function,
// run by our server (lib/firecrawl/search.ts). OPENAI, the cascade and the
// ElevenLabs agents (scripts/elevenlabs/web-search-tool.ts) share this
// definition, so the name the model calls is the name the app answers.

export const WEB_SEARCH_TOOL_NAME = "web_search";

export const WEB_SEARCH_DESCRIPTION =
  "Search the live web. Use it when the person asks about current events, prices, schedules, " +
  "releases, or anything you are unsure is still true. Say a short phrase first, such as that " +
  "you will look it up. Then answer briefly from the results, in the language of the " +
  "conversation, and never read a URL aloud.";

export const WEB_SEARCH_PARAMETERS = {
  type: "object",
  properties: {
    query: { type: "string", description: "What to search for, as a short web search query." },
  },
  required: ["query"],
} as const;

export const MAX_SEARCH_QUERY_CHARS = 400;

/** What the model reads when a search can't run: it should carry on without one. */
export const SEARCH_UNAVAILABLE =
  "Web search is not available right now. Say so briefly, then answer from what you already know.";

/** The query in a tool call's arguments (a JSON string or an object), or null. */
export function searchQueryFrom(args: unknown): string | null {
  let value = args;
  if (typeof value === "string") {
    try {
      value = JSON.parse(value);
    } catch {
      return null;
    }
  }
  const query = (value as { query?: unknown } | null)?.query;
  const trimmed = typeof query === "string" ? query.trim() : "";
  return trimmed ? trimmed.slice(0, MAX_SEARCH_QUERY_CHARS) : null;
}
