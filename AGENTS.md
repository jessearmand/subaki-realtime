# Tsubaki — realtime voice console

Brutalist/editorial voice console for talking to seven personas (aspects of one camellia spirit) over nine interchangeable realtime transports. The whole console, voice and UI, runs in **English or Japanese** from a single switch.

Stack: **Next.js 16 (App Router, Turbopack) · React 19 · Tailwind v4 · bun · oxlint/oxfmt**. ElevenLabs UI primitives (vendored) provide the orb, bars and mic picker.

It runs as `next dev` on localhost, and as a production build on the maintainer's Mac behind a Cloudflare Tunnel with Cloudflare Access in front (`mise run serve`, tsubaki.kikaigo.dev). See [Sign-in and keys](#sign-in-and-keys).

## Ground rules

- **Every user-facing change is bilingual.** New copy goes into both string tables, new persona-facing behavior must say what it does in Japanese, and new UI must survive Japanese text (longer or shorter strings, no word spaces, CJK glyph fallback). See [Multilingual](#multilingual).
- **The UI never talks to a provider directly.** Everything goes through the `SessionApi` in `lib/realtime/`.
- **Type checks and lint verify code, not features.** Look at the rendered app, in both languages, before calling a UI change done.
- **Setup guides live in `docs/`**: one per provider in `docs/providers/`, plus `cloudflare-access.md`, `web-search.md` and `memory-and-history.md`. The README only links to them, so a change to a provider's setup goes in its guide, and a new provider needs a guide and a row in the README's Providers table.
- Prefer the repo's own sources of truth (named below) over restating values in prose. Where this file and the code disagree, the code wins; fix this file.

## Build & check

- `bun install` · `bun run dev` (localhost:3000) · `bun run build`
- Lint/format are **oxc, not eslint/prettier**: `bun run lint` (oxlint) · `bun run fmt` (oxfmt write) · `bun run fmt:check`
- Types: `bunx tsc --noEmit`
- Tests: `bun run test` (`bun test lib workers`, Bun's built-in runner; `@types/bun` types `bun:test`). Tests sit next to their module as `*.test.ts` and fake their stores with `mock.module`, so they run offline without keys. `history.test.ts` walks the merged history list page by page.
- Gates, in order, before declaring done: `bunx tsc --noEmit` → `bun run test` → `bun run lint` → `bun run fmt:check` → `bun run build`. In a fresh checkout run `bun install` first; without `node_modules`, tsc fails with hundreds of misleading "cannot find module" errors.
- oxlint ignores `components/ui` and `scripts` (`.oxlintrc.json`); oxfmt ignores `*.md`, YAML, `package.json` and `fnox.toml` (`.oxfmtrc.json`).
- Phones can open `next dev` through `tailscale serve` (`*.ts.net`) or Bonjour (`*.local`): `allowedDevOrigins` in `next.config.ts` lets those hosts load the dev scripts. Without it the page never hydrates and shows the desktop layout squeezed to phone width. Another host needs adding there, and a config change needs a dev-server restart.
- One-off CLIs via `bunx` (e.g. `bunx shadcn@latest init -d -y`).

## Secrets & local services

Secrets live in **fnox** (`fnox.toml`, OS keychain-backed): `ELEVENLABS_API_KEY`, `XAI_API_KEY`, `OPENAI_API_KEY`, `GEMINI_API_KEY`, `MISTRAL_API_KEY`, `HF_TOKEN`, `TINKER_API_KEY`, `MEM0_API_KEY`, `ARCHIL_API_KEY`, `AI_GATEWAY_API_KEY`, and optionally `FIRECRAWL_API_KEY`. Each is used only by a server route that mints a short-lived token, proxies the call, or stores data. No secret reaches the client.

- Run secret-needing commands as **`fnox exec -- <cmd>`**. `fnox activate`'s shell hook doesn't fire in non-interactive shells (agent tool calls), so don't rely on it.
- **mise tasks** (`mise.toml`) wrap the common processes:
  - `mise run dev`: `fnox exec -- bun run dev`, plus the Mistral STT proxy in the background. `PORT` picks the app's port (default 3000) and the proxy takes `PORT`+1 unless `STT_PROXY_PORT` is set: `PORT=3005 mise run dev`, then `PORT=3005 mise run stop`.
  - `mise run stop`: kills whatever holds `PORT` (default 3000). This is the reliable way to clear an orphaned `next dev`, which has no stop of its own.
  - Local inference for the cascade and KYUTAI engines: `lm-local` (:8001), `audio-local` (:8002), `local-stack` (both), `personaplex-local` (:8998), each with a matching `stop-*` task. These expect sibling checkouts under `~/Develop/` and Apple-silicon tooling, so they only run on the maintainer's machine.
- `NEXT_PUBLIC_ELEVENLABS_AGENT_ID` (the fallback agent) is set in `mise.toml [env]`. Agent IDs are **not secret** (public-widget embeddable). Override it inline for a quick test: `NEXT_PUBLIC_ELEVENLABS_AGENT_ID=<id> bun run dev`.
- Without a key, an engine fails its own CALL with a readable caption ("XAI_API_KEY is not set: add a XAI key in Settings or in fnox"). The rest of the app still works, so you can verify UI without any secrets.

### Sign-in and keys

- **Every API route calls `requireUser(req)` first** (`lib/auth/require-user.ts`) and returns its Response as is. A new route must too. The STT proxy calls `requireIdentity` on each upgrade.
  - With `CF_ACCESS_TEAM_DOMAIN` + `CF_ACCESS_AUD` set, it verifies the `Cf-Access-Jwt-Assertion` JWT (jose, team JWKS, issuer, audience, expiry). One without the other refuses everybody.
  - With neither, `next dev` gets a **dev user** (an owner). A production build (`NODE_ENV=production`) refuses instead, so the tunnel can never serve the dev user. `mise run serve` loads the Access values from the fnox `tunnel` profile and runs the proxy with `NODE_ENV=production` for the same reason.
  - Owners are `TSUBAKI_OWNER_EMAILS`. **All owners share one account and key record** (`OWNER_RECORD_ID`), so the dev user on localhost and the owner on the tunnel see the same history, memory and keys. Anyone else gets `sub:<subject>`.
- **Every browser request to our own host goes through `apiFetch`** (`lib/auth/api-fetch.ts`), never plain `fetch`. Once the Access session expires, Cloudflare answers instead of us: a login redirect that `fetch` reports as a network failure, or, with the `X-Requested-With` header `apiFetch` sends, a 401. `apiFetch` turns that into `SignInExpiredError`, and `requestFailureCaption` into the "sign-in expired, reload the page" caption. The test is the `WWW-Authenticate: Cloudflare-Access` scheme, which `requireIdentity` sends too, because routes also pass on a provider's own 401.
  - A connected call talks to its provider directly and outlives the sign-in. The cascade doesn't (every turn goes through our server), so it ends the call.
  - Static files a call loads are gated as well. The mic worklet (`mic-capture.ts`) is fetched with `apiFetch` and loaded as a blob, so a blocked load isn't reported as a refused microphone.
- **The visitor id lives on the account** (`lib/auth/account.ts`, Archil `accounts/<hash>.json`). Routes take it from `user.visitorId`, never from the body. A new account gets a server-made id; the first browser that loads with an id it already held gives it to the account once (`POST /api/account/adopt`, from `lib/auth/client.ts` `syncAccount`). Only owners adopt, and every id an account holds is reserved to it (`visitors/<hash>.json`), so a browser can never hand one account's id to another. The browser then stores the account's id, which the ElevenLabs session `userId` uses (the token route returns it).
- **Provider keys go through `resolveKey(provider, user)`** (`lib/keys/resolve.ts`): the user's own key from the encrypted store first, then the fnox key for owners only. Catalog backends use `resolveEnvKey(envKey, user)`. Never read a provider key from `process.env` in a route. The store (`lib/keys/store.ts`) seals each value with AES-256-GCM under `TSUBAKI_MASTER_KEY`, bound to its record and name, on the Archil disk (`keys/<hash>.json`; paths hash the record id). Without `ARCHIL_API_KEY` records live in the process only, so a key saved in Settings never reaches the STT proxy (a separate process). Settings → PROVIDER KEYS shows state and date, never a key.
  - Not in the store: `MEM0_API_KEY` and `ARCHIL_API_KEY` (the app's own storage).
- **Testing an expired sign-in:** `mise run access-sim` runs `next dev` (keys from fnox) behind `scripts/access-sim/edge.ts`, a stand-in for the Access edge, at http://localhost:3290. `mise run access-sim-expire` (or `-- <seconds>` for later) expires the sign-in. From then on the app's own requests (`X-Requested-With`) get Access's 401 and everything else the redirect to a login page on another origin, as the live edge answers; a WebSocket already open stays open, as it does there. The login page, or `mise run access-sim-restore`, signs in again. It never touches Cloudflare.
  - *Local check on the real edge:* in a signed-in browser, delete the `CF_Authorization` cookie for the host in DevTools; the next request is treated as expired. `cf zero-trust access users revoke` also expires a real login, but signs the user out of every Access app and blocks a new login for up to a minute.
- **ElevenLabs calls start from a token** (`POST /api/elevenlabs/token` → `startSession({ conversationToken, userId })`). `scripts/elevenlabs/require-auth.ts --apply` turns on `enable_auth` for every agent; after that an agent id alone opens nothing. With no ElevenLabs key on the server, the browser falls back to the agent id, which only a public agent accepts.

### Asleep page (`workers/asleep/`)

With `cloudflared` stopped, nothing on the Mac can answer, so a Worker on the `tsubaki.kikaigo.dev/*` route does. It is separate from the Next app and deployed on its own: `mise run asleep-deploy`.

- `gate.ts` passes everything through and replaces only **page loads** that come back as **530** (Cloudflare error 1033, no tunnel) with `page.html`, status 503. API calls keep the 530. A 502 means the tunnel is up and the app isn't; it passes through.
- `/_awake` belongs to the Worker (don't add an app route there). It probes the app's `/`, so it says awake only once the app answers, not merely the tunnel.
  - kikaigo.dev's Worker asks it through a service binding, with nobody signed in. The probe then needs an Access **service token**: the Worker's secrets `ACCESS_CLIENT_ID` and `ACCESS_CLIENT_SECRET`, allowed on the `tsubaki` Access application by a Service Auth policy. Only a 2xx counts as awake, because Access answers a request it doesn't know with 401 or a login redirect. When the token expires, kikaigo.dev shows her asleep.
- Access runs **before** the Worker, so signed-out visitors get the login page first, and an expired sign-in answers `/_awake` with 401.
- Deployed with Cloudflare's **`cf` CLI**, configured in `cloudflare.config.ts`; don't add a `wrangler.jsonc`. `wrangler` is still a dev dependency because `cf` bundles through it. `cf` runs on Node 22.18+, not Bun.
- It is its own package with its own `bun.lock`, not a Bun workspace: `cf` reads the `package.json` beside its config, and a workspace would switch the whole app to Bun's isolated `node_modules` layout. The root `tsc` skips `cloudflare.config.ts`, whose types live in that package; `cf build` validates it.
- `page.html` is one file and loads nothing from our own host. Its copy is not in `lib/i18n.ts`: each text sits there in both languages, and the changing ones in `SAID`. It starts in the browser's language, because the app doesn't store its own.
- *Local check:* open `page.html` from disk for the look. After a deploy, stop `mise run serve` and reload the site: the bud shows. Start it again and she opens by herself within 30 s.

## Architecture

### Shell

- `components/tsubaki/`: our components. `app-shell.tsx` is the client boundary for the page; `providers.tsx` is the `"use client"` wrapper for client-only context providers.
- `components/ui/`: vendored ElevenLabs/shadcn. Editable, but excluded from oxlint; don't hand-fix its lint warnings.
- Mobile (`tb-mobile`) swaps the sidebar for `MobileDrawer` (`nav.tsx`), which hosts the desktop `Sidebar` unchanged. A nav change therefore lands on both layouts.
- The call view has two layouts built from the same parts (`call-orb`, `call-caption`, `call-controls`, `call-resume-bar`, `transcript-turns`): `call-view.tsx` on desktop, `mobile-call-view.tsx` on phones, with a bottom transcript sheet (`transcript-sheet.tsx`) and the `mobile-status.tsx` strip above every section. Change call behavior in the shared part, not in one layout. Phone styles are in `app/styles/mobile-call.css`.
- `hooks/`: `use-session-routing` (transport + language), `use-tweaks` (localStorage settings, dark mode), `use-ja-fonts`, `use-lm-model` (MISTRAL), `use-gateway-picks` (VERCEL CASCADE models), `use-audio-output-devices`, `use-media-query`, `use-nav-keys`, `use-conversations` (history list + detail), `use-resume` (which stored call the next CALL continues).

### Session layer (`lib/realtime/`)

`use-realtime-session.ts` exposes one `SessionApi`. Every engine hook mounts unconditionally and stays inert until its provider row is selected. `Provider.engine` in `lib/data.ts` picks the engine; a row without one falls back to the design's mock lifecycle (every current row has one). The first row is the default.

| Provider row | `engine` | Transport | Japanese (`Provider.ja`) | Where to look |
| --- | --- | --- | --- | --- |
| XAI | `xai` | Browser WS, `/api/xai/token` | `prompt` (+ transcription hint) | `use-xai-session`, `xai-agent`, `xai-audio`, `docs/xai-voice-agent-api.md` |
| OPENAI | `openai` | WebRTC, `/api/openai/token` | `prompt` (+ transcription hint) | `use-openai-session`, `openai-agent`, `config/realtime-models.json` |
| OPENAI LIVE | `openai-live` | WebRTC; the server creates the session (`/api/openai-live/session`) and attaches a sideband | `voice` | `use-openai-live-session`, `live-connection`, `openai-live-agent`, `openai-live-voices`, `config/openai-live-voices.json` |
| ELEVENLABS | `elevenlabs` | `@elevenlabs/react` (WebRTC) | `agent` | `use-realtime-session`, `elevenlabs-agent` |
| GOOGLE | `gemini` | Browser WS (v1beta `BidiGenerateContentConstrained`, `gemini-4-live`), `/api/gemini/token` | `prompt` | `use-gemini-session`, `gemini-agent`, `config/realtime-models.json` |
| MISTRAL | `cascade` | STT → LM → TTS turns, `/api/{stt,llm,tts}` + STT proxy | none | `cascade-provider` skill |
| VERCEL | `gateway` | Browser WS to Vercel AI Gateway, `/api/gateway/token` | `voice` | `use-gateway-session`, `gateway-agent`, `gateway-protocol`, `config/realtime-models.json` |
| VERCEL CASCADE | `gateway-cascade` | STT → LM → TTS, all through Vercel AI Gateway: STT over a browser WS, `/api/llm`, `/api/gateway/speech` | `voice` | `gateway-cascade-call`, `gateway-stt`, `gateway-cascade-config`, `config/gateway-cascade.json` |
| KYUTAI | `moshi` | Local WS :8998 | none | `kyutai-local-provider` skill |

- **Standalone personas** (`lib/standalone-personas.ts`) are not aspects of the spirit. ZARA (ザラ) is the dashboard-authored `explorer` agent plus `explorer-ja`, made by `scripts/elevenlabs/explorer-ja.ts` (rerun it to change the JA prompt; `gen-agent-configs.ts` doesn't cover either). One is listed only on the engines in `standalone.engines`; on any other, the last selected aspect becomes the selection (`hooks/use-persona.ts`). It keeps its own memory. Look personas up through `lib/personas.ts`; `PERSONAS` is the seven only.
- **Personas are data, not env vars.** Each engine resolves model/voice/prompt from the selected persona at `start()` (`*-agent.ts`). The provider-neutral character model is `docs/persona-architecture.md`; the shared identity prompt is `shared-persona-prompt.ts`.
- **Engine hooks read persona (and language, where they take it) through refs at `start()`**, never through stale closures.
- **Per-start attempt tokens:** a language change mid-call hangs up and restarts the *same* hook (except on Gemini once connected, which switches in place; see Routing). A shared `endedRef` boolean alone lets leftover setup from the old call resume into the new one, because the new `start()` resets it to `false`.
  - **Fenced:** xAI, OpenAI and Gemini give each `start()` its own token (`attemptRef` + `ended()`), checked by every async continuation. OPENAI LIVE gives each call its own `LiveConnection` and checks `connRef.current === conn` instead, and the two VERCEL rows do the same with a call object.
  - **Not fenced yet:** KYUTAI still relies on a shared `endedRef`, and the cascade has no per-start guard. Routing never restarts them in place, because they have no Japanese path and any route change moves the session to another hook. A fast manual hang-up → CALL could still hit the race.
  - Add the token before giving an engine a Japanese path, and in any new engine.
- Engine hooks emit status captions as **English sentinel strings**, and `localizeCaption` (`lib/i18n.ts`, `CAPTION_KEYS`) maps them to keys. Adding a caption means adding the sentinel to `CAPTION_KEYS` and its key to both tables; otherwise it shows in English during a Japanese session. Rarer error captions still pass through untranslated.

### Web search (`lib/firecrawl/`)

The live `search.web` tool. **The voice model's own web search comes first; Firecrawl is for the engines without one.** `Provider.search` (`lib/data.ts`) says which, and the tool's label in Settings and the call bar follows it. Turning the tool off disables both kinds, from the next CALL (ElevenLabs and the cascades: from the next search or turn).

| Row | `search` | How |
| --- | --- | --- |
| XAI | `builtin` | `web_search` session tool |
| GOOGLE | `builtin` | `googleSearch` in setup |
| OPENAI LIVE | `builtin` | Responses delegation to `openaiLive.searchModel` with hosted `web_search` (`liveDelegation`); with search off, client delegation with nothing behind it |
| OPENAI | `firecrawl` | Firecrawl MCP with the OAuth connection, else the `web_search` function through `/api/firecrawl/search` |
| ELEVENLABS | `firecrawl` | `web_search` client tool, attached to the agents by `scripts/elevenlabs/web-search-tool.ts --apply` |
| MISTRAL | `firecrawl` | LM function calling inside `/api/llm` (`chat-search.ts`), on backends with `supportsTools` in `config/lm-models.json` |
| VERCEL | `firecrawl` | The model delegates to the client (`delegation-created`), which searches for the visitor's last words through `/api/firecrawl/search` |
| VERCEL CASCADE | `firecrawl` | The same LM function calling as MISTRAL, in the session language |
| KYUTAI | none | PersonaPlex takes no tools |

- **Access** (`searchAccess`): the FIRECRAWL key (Settings, or `FIRECRAWL_API_KEY` for an owner) on the REST API, else the account's OAuth connection. Firecrawl accepts those OAuth tokens only on its MCP server, so that path is an MCP `tools/call`. Without either, calls work as before and have no web search.
- **The API key never reaches the browser.** `/api/firecrawl/token` answers `mode: "function"` for a key, and hands out only the short-lived MCP token.
- **The Realtime API never speaks tool results by itself.** After the response and all its calls end, the client sends `response.create` (`tool-follow-up.ts`), for MCP calls too.
- One definition (name, description, parameters) in `lib/firecrawl/config.ts` serves every engine that takes tools (VERCEL's model doesn't; its rule is in `gateway-agent.ts`). When to search is in the description, so rerun the ElevenLabs script after changing it.
- *Local check:* on each row, ask for today's news. The caption shows "searching the web…", then the answer is spoken without you saying anything more, in the session's language.

### Long-term memory (`lib/memory/`)

mem0 gives the ElevenLabs and OPENAI LIVE engines a memory of the visitor across calls. Other engines don't use it yet. It is the live `memory.recall` tool (`lib/data.ts`; `screen.capture` and `shell.exec` are still `preview` mocks): turning it off in Settings skips both recall and ingest.

- **Shared by the seven aspects.** A standalone persona has its own scope: mem0 `user_id` `<visitor id>.<persona id>` (`scope.ts`), used by the ElevenLabs recall and ingest routes. OPENAI LIVE paths don't scope, so add it there before offering a standalone persona on that engine. Memory is scoped by mem0 `user_id` only, and persona, language and source go in metadata. That fits the fiction (seven aspects of one spirit), and it avoids a mem0 trap: an AND of `user_id` + `agent_id` returns nothing, because mem0 stores the entities separately.
- **Identity** is an opaque `tsubaki-<uuid>` kept on the signed-in account (see [Sign-in and keys](#sign-in-and-keys)) and mirrored into localStorage (`lib/memory/user-id.ts`). It is the ElevenLabs session `userId` and the mem0 `user_id`. Never put a name or email in it. The server never trusts an id a browser sends; Settings → ACCOUNT shows who is signed in.
- **Lifecycle** (`call-lifecycle.ts`, wrapped by `use-elevenlabs-memory.ts`): `begin()` at CALL starts recall in parallel with connecting, `connected()` at `onConnect` sends the call's preface (a continued conversation, if any) and then the recalled memories as contextual updates, and `ended()` at `onDisconnect` ingests. The SDK callbacks carry no attempt, and a restart's old `onDisconnect` can land after the new `begin()`. So `ended()` never ends "the current call": each connect opens a conversation and each disconnect retires the oldest open one. Each `begin()` also takes an attempt token, so a recall from the previous call never reaches a restarted one.
- **Ingest reads ElevenLabs, not the browser.** `/api/memory/ingest` polls the stored conversation until it is `done`, refuses one whose `user_id` isn't the caller's, and sends only spoken turns to mem0.
- **Recall lists, it doesn't search.** Before the first utterance there is no query, and a broad "who is this" search scores barely above mem0's default threshold.
- **The framing stays in-world** (`framing.ts`, EN and JA): the persona just remembers. It never mentions notes or systems and never recites the list. A change there must keep both languages.
- **Memory is best-effort.** Recall resolves to `[]` on failure or after 5 s, and ingest never blocks the call: it is queued in localStorage (`ingest-queue.ts`) until the server answers, and one lost to an expired sign-in or the network is sent again after the next sign-in (7 days, 5 failed answers at most). Without `MEM0_API_KEY` both routes return 503 and calls work as before.
- *Local check:* make a call, tell the persona something, hang up, wait a minute, then call any persona and ask what it remembers. The fact should come back in the session's language. The conversation's `user_id` on ElevenLabs should be your `tsubaki.memory-user` value.

### Conversation history (`lib/conversations/`)

The CONVERSATIONS section (key H) lists the visitor's stored ElevenLabs and OPENAI LIVE calls in one list and reads one back; CONTINUE lets the next call pick it up on the transport that stored it.

- **Two stores, one list.** `lib/conversations/history.ts` merges them newest first; the paging cursor (`history-cursor.ts`) carries both stores' positions. Either key alone (`ELEVENLABS_API_KEY`, `ARCHIL_API_KEY`) lists its own calls. The detail route dispatches on the id: `conv_…` is ElevenLabs, `olc_…` is OPENAI LIVE.
- **ElevenLabs stores its own calls.** `/api/conversations` lists by the visitor's `user_id` (finished calls where they spoke), and `/api/conversations/[id]` returns one transcript only if its `user_id` matches; otherwise it answers 404, like a missing call. Persona and language come from the agent id (`agentPersona` in `elevenlabs-agent.ts`), not from the agent name.
- **Continuing is replay, not resume.** ElevenLabs has no way to reopen a conversation. CONTINUE selects the call's persona, routes to ELEVENLABS in the call's language (`routeTo`), and arms it (`hooks/use-resume.ts`). At connect, the tail of the old transcript goes to the agent as an in-world contextual update (`resume.ts`, EN and JA, last 40 turns). The agent's static first message still plays first; overriding it would need `platform_settings.overrides` on all 14 agents.
- **Armed only where it can run:** on the ELEVENLABS row with the call's own persona. A continued call that ends spends the target, except when routing replaced it mid-call (a language change); the replacement continues the same conversation.
- **OPENAI LIVE calls are ours to store.** GPT-Live keeps no transcripts we can read back, so `/api/openai-live/session` creates the session server-side, then attaches a sideband WebSocket (`…/live/sessions/{id}/attach`) that hears the same transcript deltas (`live-capture.ts`). The record goes to the Archil disk (`config/archil.json`, `lib/storage/archil.ts`, `live-store.ts`) at `tsubaki/openai-live/calls/<userId>/<callId>.json`, checkpointed every 10 s and finalized at `session.closed`, which is also when mem0 ingests it (`lib/memory/live-ingest.ts`). An index of empty markers (`index/<userId>/<inverted start>_<callId>`) lists newest first without reading records.
  - Archil's S3 listing **ignores `start-after`**, so `listIndex` skips past the cursor itself. Archil also keeps **directory markers**: delete a directory's files before the directory.
  - Captures live in the dev server process. Restarting it mid-call loses the tail since the last checkpoint; the record then lists as abandoned after 15 minutes.
  - **Mirror to S3:** `mise run mirror-archil -- <bucket>` (`scripts/archil/mirror-to-s3.ts`, plan logic in `lib/storage/mirror-plan.ts`) copies the disk into a bucket through the AWS CLI. It is one way and additive, and the app never reads the bucket. A match is decided by content: an S3 ETag is the MD5 only for single-part SSE-S3 uploads, so any other object of the right size is read back and hashed. The disk is Archil-managed, so S3 Replication can't read it. The bucket name stays out of this public repo.
  - **Titles are generated.** ElevenLabs writes `call_summary_title` and `transcript_summary` itself. For an OPENAI LIVE call, `live-digest.ts` asks the text model in `config/realtime-models.json` (`openaiLive.summaryModel`) for both, in the call's language, when the call ends, and stores them on the record. A history load fills in any that are missing (older, abandoned or failed calls) and waits up to 5 s; a slower one shows on the next load, and a failed one is retried after 5 minutes. Until then the call lists under the visitor's opening line. Without `OPENAI_API_KEY` nothing is generated.
  - Startup seeding (`live-seed.ts`): recalled memories, then as much of a continued call as fits (newest turns kept), then the greeting, all within GPT-Live's 128-message / 8,192-token `input` cap.
- **Other transports can't read these calls.** xAI and OpenAI could seed a session with `conversation.item.create`, and Gemini with `clientContent` turns, but none of that is wired; continuing elsewhere is pending.
- *Local check:* continue a stored call, press CALL, and ask what you were talking about. The persona should answer from the old call without reading it back.

## Multilingual

One `Lang` (`lib/lang.ts`: `"en" | "ja"`) drives three things together: which agent or prompt the session runs on, the UI copy, and the document language (`<html lang>`, `.tsubaki[data-lang]`).

**Voice.** Each transport speaks Japanese at its own level (`Provider.ja`):
- `agent` (ElevenLabs): a dedicated JA platform agent per persona (`tsubaki-<id>-ja`, `PERSONA_AGENT_IDS_JA`), with its own JA prompt and a cast native-speaker voice.
- `voice` (OPENAI LIVE): Japanese through the instructions like `prompt`, but spoken by a native voice cast per persona (`config/openai-live-voices.json`): harema (feminine), shida (masculine), or a custom voice made from a text description by `scripts/openai-live/create-voices.ts` (needs the `api.voices.write` key scope). Until a custom voice has an id, the built-in voice speaks.
- `voice` (the VERCEL rows): the same, with voices cast in `gateway-agent.ts` and `config/gateway-cascade.json`. AssemblyAI has one Japanese voice, a feminine one, so on that model the masculine personas keep their English voice. `ja-voice.ts` names the voice in the UI. All of these castings are from descriptions, not yet by ear.
- `prompt` (xAI, OpenAI, Gemini): `localizeAgent` (`lib/realtime/japanese.ts`) appends a language rule to the English persona prompt in both languages, so the toggle, not the language the user speaks, decides the reply language. For Japanese it also swaps the opening direction for the persona's `ja.greet`. The voice stays the same. xAI and OpenAI have no parameter for the spoken language, only a hint for transcribing the user (xAI's `language_hint`, sent as `ja` in Japanese sessions only); Gemini also sets `speechConfig.languageCode` `ja-JP` at setup (`SPEECH_LANGUAGE` in `gemini-agent.ts`), a hint that doesn't override the prompt's language. By ear it makes no audible difference against a call switched to Japanese mid-call without it, so the in-place switch below costs nothing.
- none (MISTRAL, KYUTAI): no Japanese path. Voxtral TTS has no Japanese and PersonaPlex is English-only. Don't fake one; set `ja` on the provider row only once the engine really speaks it.

**Routing** (`hooks/use-session-routing.ts`):
- Japanese picked on a no-path transport fails over to the last transport a Japanese session ran on, else the best available (`agent`, then `voice`, then `prompt`).
- A no-path transport picked while Japanese is on drops the language to EN.
- Any transport or language change during a call ends it and opens a new session; nothing is handed over mid-call. The exception is `SessionApi.switchLang`: on GOOGLE, once connected, a language change sends a Gemini 4 Live `contextUpdate` with the other language's prompt plus `languageSwitchNote` and keeps the call (notice: "same session"). The note is needed: with the rule alone, a few turns of Japanese history keep the model answering in Japanese after a switch to EN. Only the system instruction changes; `speechConfig` (voice, `languageCode`) stays as the call was set up. `routing-notice.tsx` explains each re-route.

**UI copy** (`lib/i18n.ts`, read through `useT()` from `components/tsubaki/i18n-context.tsx`):
- Every UI label has a key in **both** `STRINGS.en` and `STRINGS.ja`. Missing JA keys fall back to EN silently, so check parity when adding keys.
- Data-borne copy (provider notes, tool labels) stays English in `lib/data.ts` and gets a JA-only override key, read via `t(key, vars, fallback)`.
- Keep technical identifiers untranslated in both tables: vendor names, model/engine ids, tool names, device names.
- Personas carry their Japanese face in `Persona.ja` (name, aspect, traits, desc, voice, greet). Show it whenever the language is JA.
- The Tweaks panel is a design tool and stays English on purpose. The vendored mic picker is also still English.

**Type.** Plex Mono / Newsreader carry no CJK, so `--tb-mono` / `--tb-serif` fall back per glyph to Noto Sans/Serif JP (self-hosted from `@fontsource/noto-*-jp`, unicode-range sliced, never preloaded), or to the Tweaks pick (`lib/ja-fonts.ts`, loaded from Google Fonts on demand). JA-specific typography (strict kinsoku line-breaking, upright instead of synthesized-italic serif, extra leading, sizing) lives under `.tsubaki[data-lang="ja"]` in `app/globals.css`; put JA type fixes there, not in component styles.

**Adding a language** means extending `Lang`/`LANGS`, adding a full `STRINGS` table, giving each persona that language's fields, deciding each provider's support level, and generalizing what is currently Japanese-specific (`japanese.ts`, `Persona.ja`, `Provider.ja`, the JA agent IDs, the CJK font fallback). Treat it as a design task, not a find-and-replace.

## Gotchas

### React / Next
- **Keep `"use client"` at boundaries.** Next's TS plugin flags function props on components exported from a `"use client"` file (error 71007). Leaf components stay plain modules inside the client graph so they can take function props. Hooks and engine modules carry the directive harmlessly.
- **Client-only providers go behind a wrapper.** `@elevenlabs/react`'s `ConversationProvider` calls `createContext` at module load. Import it only from a `"use client"` file (`providers.tsx`); importing it into a Server Component (`page.tsx`) fails the build with "createContext is not a function".
- **No SSR for the WebGL `Orb`** (R3F). Render it only behind a mounted guard (`orb-visualizer.tsx`).
- **`<html>` carries `suppressHydrationWarning`** (`app/layout.tsx`). Chrome for iOS adds a `__gcrremoteframetoken` attribute to `<html>` before React hydrates, and the dev overlay shows a hydration mismatch on every load. The flag covers only `<html>`'s own attributes, not its children, so it hides no mismatch in our components. Don't remove it, and don't add the flag further down to quiet a real mismatch.
- **Height chain:** `.tsubaki` is `height:100%`, so `<body>` must stay `h-full overflow-hidden` (not `min-h-full`), or the 50/50 call layout overflows the viewport.
- Dark mode toggles `.dark` on `<html>` (shadcn and the vendored orb read it) **and** `.tsubaki-dark` on `.tsubaki` (our CSS vars `--bg/--ink/--accent`). Set both.

### Realtime audio
- **`useConversation` methods throw before `startSession()`** ("No active conversation"). Guard `setMuted` / `getInputVolume` / `getOutputVolume` on `status === "connected"`. They run as soon as the ELEVENLABS row is selected, not just mid-call.
- **Never route the OpenAI WebRTC `<audio>` element through `createMediaElementSource`.** Chrome's echo canceller references the directly played remote track. Rerouting playback through Web Audio bypasses AEC, so on speakers the model hears its own voice and answers itself. Play the element directly; the orb reads a passive `createMediaStreamSource(remote)` analyser that is never connected to `destination`.
  - *Local check:* a call on laptop speakers (no headphones) must not produce phantom user turns.
- **OpenAI half-duplex mic gating** (barge-in off, the default): the mic track is silenced from `output_audio_buffer.started` until `stopped` / `cleared`. Not `response.done`, which fires while the audio tail is still playing, and that tail is the echo. Voice barge-in is the Settings INTERRUPTIONS toggle (`voiceBargeIn` tweak), meant for headphone users.
  - *Local check:* same speaker test; the agent's last syllable must not come back as a user turn.
- **INTERRUPTIONS and PUSH-TO-TALK apply only to some rows.** `Provider.bargeIn` and `Provider.sendTurn` (`lib/data.ts`) say which; Settings greys the switch out elsewhere and explains why. Keep them in step with what the engine does.
- **OPENAI LIVE is full duplex.** No half-duplex mic gating; Chrome's echo canceller does the work, with the same direct `<audio>` playback as OPENAI. GPT-Live has no response or turn events: turns are grouped by delta timing (`live-transcript.ts`) and "speaking" follows the output level. An unknown voice fails session creation with a misleading 403 "Voice session access denied".
  - *Local check:* a call on laptop speakers must not produce phantom user turns; talk over the agent and it should yield.
- **xAI must be told where a reply was cut off.** It generates a reply far faster than it plays, so `cutReply` (`use-xai-session.ts`) sends `conversation.item.truncate` with the milliseconds heard, from `PlaybackQueue.stop()`, on both the interrupt button and voice barge-in. Audio of a cut reply that is still in flight is dropped. xAI itself detects speech late just after a reply (2.6 to 7.4 s in tests), so slow voice barge-in there isn't our bug.
- **xAI handles first-person crisis messages itself.** It sends an empty `completed` reply, then speaks its own safety message as a second reply, in English even in a Japanese call. The persona prompt's crisis rule doesn't run there. Don't treat the first `response.done` as the end. In a Japanese call the app drops that message and speaks its own line instead (`xai-silent-reply.ts`). In English it plays, and the line is spoken only if nothing is audible 3 s after the empty reply.
- **xAI rejects PCM rates above 48 kHz**, and with them the whole audio config. `openXaiAudioContext` uses the device's rate when xAI accepts it, else 48 kHz.
- **The speaking waveform** (`waveform.tsx`, shape in `lib/realtime/waveform.ts`) reads `SessionApi.readOutputBands`: frequency bands from a passive `AnalyserNode` (`spectrum.ts`), never in the playback path. An engine whose audio can't be read returns `false` and gets an approximate wave from `getOutputVolume` (the cascade does).
- **Vercel AI Gateway has a separate API per kind of model**, and that is why it has two rows: a realtime WebSocket (VERCEL), and a transcription WebSocket, chat completions and a speech endpoint (VERCEL CASCADE). A token opens one socket, for one model, and for transcription only if minted with `routeKind: "transcription"`; otherwise the socket closes with 1006. Audio models from makers that have a row of their own (Google, ElevenLabs, xAI, Mistral, OpenAI) stay out of both catalogs. That is about audio only: language models may repeat a maker, or a model the MISTRAL row has.
- **VERCEL runs Meta's Muse** (`use-gateway-session.ts`), through the gateway's normalized events, not Meta's.
  - The first event must be a `session-update`, and a second one closes the session (1008). So nothing about the session can change during a call.
  - `session-created` is the confirmation; there is no `session-updated`.
  - One `context-append` holds at most 1,024 tokens, so longer text goes in parts (`splitContext`).
  - No tools, no conversation items. `context-append` tells the model something and `response-create` makes it speak. A delegation carries no query.
  - On voice barge-in the reply's `response-done` (`cancelled`) comes *before* `speech-started`.
- **VERCEL CASCADE's turn-taking is in `gateway-cascade-call.ts`.** The transcriber may end a turn at a pause in mid-thought, so until the answer is audible, more speech takes the turn back and both parts are answered together. While the persona speaks the transcriber gets silence unless INTERRUPTIONS is on; it never gets nothing, because the session would lapse. Words from just before a reply can still be transcribed while it plays; with INTERRUPTIONS off they are dropped, never cutting the reply off or waiting for Send. The greeting answers nobody, so with INTERRUPTIONS off the call doesn't listen until it has been heard: words said while connecting are dropped too. The model's history keeps only the clauses that were heard. A final transcript that comes after the call stopped waiting for it is matched by its text (`late-transcript.ts`), because the gateway sends no utterance ids.
  - *Local check:* pause in the middle of a question; there should be one user turn and one answer. Talk while the call connects, with PUSH-TO-TALK on and off: the greeting still plays, and those words appear nowhere.
- **"speaking" lasts until the audio has been heard, not until it is generated.** xAI, OpenAI and Gemini finish sending a reply before playback ends. End the state from `PlaybackQueue.whenDrained` or OpenAI's `output_audio_buffer.stopped`, not from `response.done` / `turnComplete` alone.
- **Gemini** output is fixed at 24 kHz, so `PlaybackQueue` takes an explicit buffer rate. One server message can bundle audio, transcripts and turn flags, so handle each field independently, never with else-if.

### ElevenLabs
Before writing ElevenLabs API code, read the matching skill in `.claude/skills/` (`agents`, `speech-engine`, `setup-api-key`, `text-to-speech`, `speech-to-text`, `voice-changer`, `voice-isolator`). They carry current CLI/SDK usage. The app connects over WebRTC with a conversation token from `/api/elevenlabs/token` (see [Sign-in and keys](#sign-in-and-keys)).

- **Agent prompts are generated.** `scripts/elevenlabs/gen-agent-configs.ts` is the versioned source of truth for all 14 agents (7 personas × EN/JA): prompts, casting and tuning. `create-agents{,-ja}.sh` and `cast-voices{,-ja}.sh` push and cast them. Agent IDs are mapped in `lib/realtime/elevenlabs-agent.ts` (`PERSONA_AGENT_IDS`, `PERSONA_AGENT_IDS_JA`); unmapped personas fall back to `NEXT_PUBLIC_ELEVENLABS_AGENT_ID`. A new persona needs both language variants. The agents' TTS model per language comes from `config/realtime-models.json` (`elevenlabs.ttsModel`), which the UI's MODEL label also reads; change it there, then regenerate and push.
- **CLI project files are disposable.** `agents.json` and `agent_configs/` are gitignored and live in the main repo root. In a fresh worktree, regenerate them with `elevenlabs agents init && yes | elevenlabs agents pull` (`pull` has no `--yes`). Pulled configs are full platform snapshots (~400 lines); the generator emits lean ones. Both push fine.
- **livekit-client is unpinned.** `@elevenlabs/react` 1.13 / client 1.21 resolves livekit-client 2.22, and the WebRTC handshake is clean there. The skill's old `livekit-client 2.16.1` override would now break the dependency range; re-add a pin only if `/rtc/v1` 404s reappear.
- **Account-level TTS failures look like agent bugs.** If a session dies at the greeting with `dependency_error` 1002 "payment issue", TTS is blocked on the account side. Probe with a direct `POST /v1/text-to-speech`. A `401 detected_unusual_activity` or a `free_disabled` subscription needs a paid plan, not a config change. The conversation log (`GET /v1/convai/conversations/{id}` → `metadata.error`) has the real reason.
- **API key scopes are dashboard-managed.** A write failing with 401 `missing_permissions` (e.g. `convai_write`, `add_voice_from_voice_library`) means the key needs rescoping in the dashboard; it isn't an auth bug. The CLI has its own stored login (`elevenlabs auth whoami`), separate from the fnox key.

### Fonts
- **Don't move the Japanese families back to `next/font/google`.** It downloads all ~620 Noto JP slices from Google at build time, and that fetch flakily failed CI (Turbopack: "next/font/google queries have exactly one entry"). Fontsource ships the same slices as plain CSS. Latin families (Plex Mono, Newsreader) are small and stay on `next/font`.

### Tooling
- **There is deliberately no `CLAUDE.md`; this file is the only instruction file.** Codex and other AGENTS.md-native agents read it directly. Local Claude Code loads it through the `agents-md` mod ([`anthropics/claude-code` · `mods/agents-md`](https://github.com/anthropics/claude-code/tree/main/mods/agents-md), `claude-md-and-agents-md` mode). The mod is installed per user, not from a marketplace, and isn't part of this repo. Claude Code without it, such as the GitHub Actions in `.github/workflows/claude*.yml`, must be told to read `AGENTS.md` explicitly. Don't recreate `CLAUDE.md` to fix that.
- **`next dev` manages the `nextjs-agent-rules` block** at the end of this file (Next 16.3+): it re-adds the block whenever it detects a coding agent, so leave it committed and don't edit inside the markers. `agentRules: false` in `next.config.ts` would remove it.
- **oxfmt may ignore `.gitignore` inside git worktrees** (`.git` is a file there). Generated JSON must therefore already pass `fmt:check`; the ElevenLabs generator handles this.
  - *Local check:* in a worktree with `agent_configs/` present, `bun run fmt:check` should stay clean.
- **Maintainer-local agent hooks** (Claude Code settings, not in this repo) block writes to `.env*` and expect `rg` rather than `grep` / `find -name` in shell commands. Document env vars in the matching guide under `docs/` instead of `.env` files.
  - *Local check:* if a `.env*` write or a `grep` call is refused by a hook, that's this, not a sandbox problem. Cloud and other agents may not have these hooks at all.

## Verifying UI

Drive the running app in a browser at **1440×900** (desktop) and **390×844** (mobile drawer layout), in **both EN and 日本語**. The chrome-devtools MCP works well: `evaluate_script` + `el.click()` for nav. Check at least:

- The changed view in both languages: no clipped or overflowing JA strings, no English left in the JA UI (apart from identifiers and the known gaps above), and persona cards showing their JA face.
- Switching language or transport while idle shows the right notice (failover / downgrade / none).

Calls themselves need provider keys and a microphone, so they are **local checks**. For engine or routing changes, start a call, then switch language mid-call and while still connecting. The call should reopen once on the new agent or prompt, in the right language, with no duplicate connection and no stale "call ended". On GOOGLE a connected call doesn't reopen: the next reply should come in the new language on the same connection.

<!-- entire-agent:begin -->
Read .entire/agent-guide.md for this repository's workflow, source inspection, and verification guidance.
@.entire/agent-guide.md
<!-- entire-agent:end -->

<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->
