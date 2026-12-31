# Web search

The `search.web` tool in Settings uses the voice model's own web search where
there is one, and **Firecrawl** where there isn't:

| Row | Web search |
| --- | --- |
| XAI, GOOGLE, OPENAI LIVE | built in (`web_search`, `googleSearch`, hosted `web_search`) |
| OPENAI, ELEVENLABS, VERCEL, VERCEL CASCADE, MISTRAL | Firecrawl |
| KYUTAI | none: PersonaPlex takes no tools |

Give Firecrawl access in one of two ways; without either, those rows run
without web search:

- **An API key** in Settings → PROVIDER KEYS (FIRECRAWL), or for the owner
  `FIRECRAWL_API_KEY` in **fnox**.
- **The OAuth connection** described [below](#web-tools-via-firecrawl-mcp-oauth).

## ElevenLabs agents

ElevenLabs agents also need the `web_search` client tool attached, once, with a
key that has `convai_write`. Without `--apply` the script only shows what would
change:

```bash
fnox exec -- bun run scripts/elevenlabs/web-search-tool.ts --apply
```

## Web tools via Firecrawl MCP (OAuth)

The OPENAI engine can search and read the live web through **Firecrawl's
remote MCP server**. Remote MCP tools are executed **by the Realtime API
itself** — the browser only configures access in `session.update` and listens
to lifecycle events (`mcp_list_tools.*`, `response.mcp_call.*`); it never runs
the tools. The tool surface is deliberately narrow: `firecrawl_search` +
`firecrawl_scrape` via `allowed_tools`, with `require_approval: "never"`
(both are read-only web operations). See `firecrawlMcpTool()` in
`lib/realtime/openai-agent.ts`.

Auth uses Firecrawl's **keyless OAuth endpoint** (`https://mcp.firecrawl.dev/v2/mcp`)
instead of the API-key-in-URL form, so this path needs no `fc-` key:

1. Start the dev server and open **`http://localhost:3000/api/firecrawl/oauth/start`**
   once. This registers a public OAuth client (Dynamic Client Registration),
   runs Authorization Code + PKCE against firecrawl.dev, and redirects back.
   The server needs `TSUBAKI_MASTER_KEY` to store the result, which `mise run dev`
   doesn't load by default (see
   [Cloudflare Access](cloudflare-access.md#one-time-setup), step 3).
2. Tokens land in your account's encrypted key store (`firecrawl-oauth`; an
   old `.firecrawl/oauth.json` is imported once). Access tokens last
   ~1h; the refresh token rotates on every server-side refresh — no manual
   upkeep after the one-time consent.
3. On each CALL, the session hook POSTs `/api/firecrawl/token` and, if
   connected, injects the MCP tool (plus a `# Web Tools` prompt section) into
   the session config. Not connected, but with an API key → the app's own
   `web_search` function instead. Neither → the call proceeds voice-only.

The browser sees only the short-lived scoped access token — that is the OAuth
trade Firecrawl documents (revocable per-client, small blast radius), versus a
raw API key that never expires.
