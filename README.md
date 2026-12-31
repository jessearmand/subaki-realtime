# TSUBAKI — realtime voice console

[![Oxc](https://github.com/jessearmand/subaki-realtime/actions/workflows/oxc.yml/badge.svg)](https://github.com/jessearmand/subaki-realtime/actions/workflows/oxc.yml)
[![Build](https://github.com/jessearmand/subaki-realtime/actions/workflows/build.yml/badge.svg)](https://github.com/jessearmand/subaki-realtime/actions/workflows/build.yml)
[![CodeQL](https://github.com/jessearmand/subaki-realtime/actions/workflows/codeql.yml/badge.svg)](https://github.com/jessearmand/subaki-realtime/actions/workflows/codeql.yml)
[![License: MPL 2.0](https://img.shields.io/badge/License-MPL_2.0-brightgreen.svg)](LICENSE)

A brutalist inspired design of realtime voice console inspired by [古椿の霊](https://grokipedia.com/page/furutsubaki_no_rei) a yokai (妖怪) in Japanese folklore, made with Claude Design, and built from **ElevenLabs UI** primitives.

Four screens — Sessions (voice interaction), Personas, Providers, Settings
— with a full call lifecycle (idle → connecting → listening → speaking → interrupted → ended).

Multi-provider by design: the UI binds to a provider-agnostic session adapter.
Every provider row runs the mocked lifecycle except **ElevenLabs**, which is
wired to a real agent via `@elevenlabs/react`.

## Stack

- **Next.js** (App Router) · **React 19** · **Tailwind v4**
- **bun** package manager · **oxlint** + **oxfmt** (lint/format)
- **ElevenLabs UI** (shadcn-style, copied into `components/ui/`): `Orb` (WebGL,
  gradient style), `BarVisualizer` (soundbars), `MicSelector` (device picker)
- Hybrid orb: ElevenLabs WebGL orb for `gradient`; ported CSS/SVG orb for
  `mono` / `particles`

## Getting started

```bash
bun install
bun run dev        # http://localhost:3000
```

Or via **mise** tasks (load fnox secrets and give you a clean stop):

```bash
mise run dev       # dev server + Mistral STT proxy (all fnox keys loaded)
mise run stop      # stop the server on PORT (default 3000)

PORT=3005 mise run dev    # another port, e.g. when 3000 is taken
PORT=3005 mise run stop
```

The STT proxy takes the port after the app's (3001 by default, 3006 above). Set
`STT_PROXY_PORT` to put it elsewhere. A port already in use is an error.

`mise run dev` also starts the realtime-STT proxy in the background (and stops it
with the server) so the cascade engine works out of the box — see the Cascade
section below.

The default fnox profile holds only the app's provider keys.
`CLAUDE_CODE_OAUTH_TOKEN` (remote-control / CI use of Claude Code) sits in a
separate `remote` profile — run `fnox -P remote exec -- <cmd>` when you need it.
Keeping it out of the default profile matters: an OAuth token in the environment
overrides Claude Code's stored Claude Max login, so `fnox exec -- claude` would
otherwise silently authenticate as a token instead of your subscription.

## Serving it behind Cloudflare Access

`mise run serve` builds the app and serves it from this Mac through a Cloudflare
Tunnel at **tsubaki.kikaigo.dev**, with Cloudflare Access (email one-time PIN)
in front. Only addresses in the Access policy get a code; the app checks the
signed Access token again on every API route and on the STT proxy
(`lib/auth/require-user.ts`).

One-time setup:

1. In the Zero Trust dashboard, add a self-hosted Access application for
   `tsubaki.kikaigo.dev` (all paths), with an Allow policy on your email and
   the One-time PIN login method. Copy the team domain and the AUD tag.
2. `cloudflared tunnel create tsubaki`, then
   `cloudflared tunnel route dns tsubaki tsubaki.kikaigo.dev` (this makes the
   DNS record). Copy `config/cloudflared.example.yml` to `config/cloudflared.yml`
   and put in the tunnel's credentials file.
3. fnox: `TSUBAKI_MASTER_KEY` (32 random bytes: `openssl rand -base64 32`) in
   the default secrets, and `CF_ACCESS_TEAM_DOMAIN`, `CF_ACCESS_AUD`,
   `TSUBAKI_OWNER_EMAILS` in a `tunnel` profile. `mise run dev` doesn't load
   that profile, so localhost keeps the dev user.
4. Open `http://localhost:3000` once in the browser that holds your history:
   it gives your account its visitor id, and every device you sign in on then
   shows the same calls and memories.

**While the tunnel is down.** `workers/asleep` is a Cloudflare Worker on
`tsubaki.kikaigo.dev/*`. It passes every request on to the tunnel, and when no
`cloudflared` is connected it answers page loads with its own page: Tsubaki
asleep, as a closed camellia bud. The page asks `/_awake` every 30 s (or when
you knock) and opens the console once the app answers. Access still comes
first, so a signed-out visitor signs in before seeing it. Deploy it with
`mise run asleep-deploy` (Node 22.18+, and `bunx cf auth login` once); to look
at the page alone, open `workers/asleep/page.html` in a browser.

**Keys.** Settings → PROVIDER KEYS saves your own API keys, sealed with
AES-256-GCM under `TSUBAKI_MASTER_KEY` on the Archil disk (`lib/keys/`). The
page only ever sees each key's state. A route uses your own key first; only
an owner (`TSUBAKI_OWNER_EMAILS`, and the dev user) falls back to the fnox
keys. If you lose the master key, the saved keys can't be read: type them
again. A removed or replaced key can keep working on the STT proxy for up to
30 s, until its read cache expires. `MEM0_API_KEY` and `ARCHIL_API_KEY`
stay server keys.

Other scripts:

```bash
bun run lint       # oxlint
bun run fmt        # oxfmt (write)
bun run build      # production build
```

## Wiring the real ElevenLabs provider

Create `.env.local` (gitignored):

```bash
NEXT_PUBLIC_ELEVENLABS_AGENT_ID=your-agent-id
ELEVENLABS_API_KEY=your-api-key
```

Each CALL asks `POST /api/elevenlabs/token` for a short-lived WebRTC token for
the persona's agent, so once the agents require auth only a signed-in user can
start a call. `fnox exec -- bun run scripts/elevenlabs/require-auth.ts --apply`
turns `enable_auth` on for every agent the app opens (needs `convai_write`);
without `--apply` it only shows what would change. Without an ElevenLabs key on
the server, a public agent still opens with its id alone.

Then pick the **ELEVENLABS** row under Providers and press CALL — it grants the
mic, streams a live transcript, and drives the orb/bars from real audio.

### Per-persona agents

ElevenLabs keeps the whole persona server-side, so each Tsubaki persona gets its
own platform agent. The versioned source of truth (prompts, voice casting, turn
eagerness, TTS speed) is **`scripts/elevenlabs/gen-agent-configs.ts`** — the
ElevenLabs counterpart of `lib/realtime/xai-agent.ts`. The CLI project itself
(`agents.json`, `agent_configs/`) stays gitignored at the repo root.

From the repo root, with an API key that has the `convai_write` scope (the CLI's
stored `elevenlabs auth login` or `fnox exec`):

```bash
bun run scripts/elevenlabs/gen-agent-configs.ts       # regenerate agent_configs/tsubaki-*.json
fnox exec -- bash scripts/elevenlabs/create-agents.sh # create the 7 agents, print their IDs
```

Paste the printed IDs into `PERSONA_AGENT_IDS` in
`lib/realtime/elevenlabs-agent.ts`; the selected persona then picks its agent,
falling back to `NEXT_PUBLIC_ELEVENLABS_AGENT_ID` for unmapped personas.

The casting draws from the shared voice library (`GET /v1/shared-voices`);
the voices are added to the workspace (one per persona, keeping their catalog
voice IDs) by:

```bash
fnox exec -- bash scripts/elevenlabs/cast-voices.sh
```

This needs the `add_voice_from_voice_library` scope on the key. Audition by
ear and recast freely — edit `voiceId` in the generator, regenerate, and
`elevenlabs agents push`.

### Long-term memory (mem0)

ElevenLabs and OPENAI LIVE calls remember the visitor across sessions, through
[mem0](https://docs.mem0.ai). Memory is shared by all seven personas: they are
aspects of one spirit, so any of them may recall what you told another. The
persona and language of each call are kept as mem0 metadata.

1. **Recall.** When you press CALL, `POST /api/memory/recall` lists your recent
   memories in parallel with connecting. Once the call is up they go to the agent
   as a contextual update (`lib/memory/framing.ts`, EN and JA), so the greeting
   is not personalised but every later turn is. Recall times out after 5 s and
   never blocks a call.
2. **Ingest.** On hangup the browser posts the conversation id to
   `POST /api/memory/ingest`. The server waits for ElevenLabs to finish the
   conversation, checks that it belongs to you, and sends its spoken turns to
   mem0, which extracts the facts asynchronously.

Your identity is an opaque `tsubaki-<uuid>` kept on your account
(`lib/auth/account.ts`), so it follows your login, not the browser. It is
passed to ElevenLabs as the session `userId` and to mem0 as `user_id`; the
server always takes it from the account, never from a request. The secret is
`MEM0_API_KEY` in **fnox**; without it the routes return 503 and calls run
without memory. Memory is the `memory.recall` tool in Settings; turning it off
skips recall and ingest.

### Conversation history

The **CONVERSATIONS** section lists your stored ElevenLabs and OPENAI LIVE calls
(see [below](#wiring-the-openai-live-provider-gpt-live)), newest first,
with a title (ElevenLabs' own, or your first line on OPENAI LIVE), and reads one
back. **CONTINUE** switches to the transport that stored the call, with that
call's persona and language. On the next CALL the end of
the old transcript goes to the agent as context, so it picks up the thread
after its usual greeting. ElevenLabs has no native resume, and the other
transports can't read ElevenLabs calls yet. The routes
(`POST /api/conversations`, `POST /api/conversations/[id]`) use
`ELEVENLABS_API_KEY` and `ARCHIL_API_KEY` (either one lists its own calls) and
only return calls that are yours.

## Wiring the real xAI Grok provider

xAI's realtime API is **WebSocket-only** (no native browser WebRTC). The browser
connects directly to `wss://api.grok.com/v1/realtime`, authenticated by a short-lived
**ephemeral client-secret** minted server-side at `POST /api/xai/token` — the
secret `XAI_API_KEY` never reaches the client.

The only secret is the API key — keep it in **fnox** and run via
`fnox exec -- bun run dev`. No `XAI_*` values live in `.env` files.

Everything declarative (model, voice, multi-line instructions, opening line,
tools) lives in a typed config module — **`lib/realtime/xai-agent.ts`** — the way
ElevenLabs keeps each agent in `agent_configs/*.json`. It's a shared `BASE`
(model/tools/turn-detection) plus a **per-persona** map: each app persona
(`ARIA`/`ONYX`/`SAGE`/`NOVA`/`ECHO`/`CIPHER`/`VESPER`) maps to a Grok voice + its own
prompt + greeting. The selected persona drives the live session via
`resolveXaiAgent(personaId)`. Edit that file to personalize — no env strings.

Pick the **XAI** row under Providers (it's the default), choose a persona, and
press CALL — it mints a token, opens the WebSocket, captures the mic as PCM16,
plays the agent's audio, streams transcripts, and barges in on server-VAD speech
detection. Without `XAI_API_KEY` set, CALL shows a clear "XAI_API_KEY is not set"
caption instead of connecting.

## Wiring the real OpenAI provider

OpenAI's realtime API (`gpt-realtime-2.1`) connects over **WebRTC** — the browser's
peer connection carries the audio both ways, so there's no hand-rolled PCM
pipeline. A short-lived **ephemeral key** is minted server-side at
`POST /api/openai/token`; the browser then POSTs its SDP offer straight to
`https://api.openai.com/v1/realtime/calls` with that key, and session control +
transcripts flow over the `oai-events` data channel. The secret `OPENAI_API_KEY`
never reaches the client.

Keep `OPENAI_API_KEY` in **fnox** and run via `fnox exec -- bun run dev`. No
`OPENAI_*` values live in `.env` files.

Per-persona config (voice, multi-line instructions, opening line, reasoning
effort, turn-detection) lives in the typed module **`lib/realtime/openai-agent.ts`**
— a shared `BASE` (model / reasoning / `gpt-realtime-whisper` input transcription /
turn-detection) plus a per-persona map of OpenAI voice + prompt + greeting,
resolved by `resolveOpenaiAgent(personaId)`. The model ids themselves live in
**`config/realtime-models.json`** (read by `lib/realtime/realtime-model-config.ts`),
the single source shared by the agent `BASE`, the `/api/openai/token` mint route,
and the Providers UI label — bump the model there and every consumer follows. The persona `instructions` follow a
light slice of OpenAI's Realtime 2.0 prompt skeleton (Role, Personality & Tone,
Pacing, Unclear Audio, Variety).

Pick the **OPENAI** row under Providers, choose a persona, and press CALL — it
mints a key, negotiates WebRTC, plays the agent's audio, shows the user + agent
transcripts (whisper for input), and barges in on server-VAD speech detection.
Without `OPENAI_API_KEY` set, CALL shows a clear "OPENAI_API_KEY is not set"
caption instead of connecting.

## Wiring the OPENAI LIVE provider (GPT-Live)

The **OPENAI LIVE** row runs `gpt-live-1.1`, OpenAI's full-duplex voice model:
it listens while it speaks, so you can talk over it at any time. GPT-Live has no
browser token, so the server creates the session:

1. The browser posts its SDP offer to `POST /api/openai-live/session`.
2. The server recalls your memories (mem0, at most 2 s) and, for CONTINUE,
   reads the earlier call. It sends them with the persona prompt and voice to
   `POST /v1/live/sessions` and returns the SDP answer.
3. The server attaches a sideband WebSocket to the session and records the
   transcript to an **Archil** disk (`config/archil.json`). When the call
   ends, the record is closed and sent to mem0.

Japanese uses a native voice for each persona (`config/openai-live-voices.json`):
`harema` (feminine) or `shida` (masculine), or a custom voice made from a
text description. To create the custom voices, give the OpenAI key the
`api.voices.write` scope and run:

```sh
fnox exec -- bun scripts/openai-live/create-voices.ts
```

The script writes each voice id back to the config. Until a voice has an id,
the built-in voice speaks.

To keep a copy of the stored calls in an S3 bucket of your own, run:

```sh
mise run mirror-archil -- <bucket> --dry-run   # show what would be uploaded
mise run mirror-archil -- <bucket>
```

It reads the disk through Archil and uploads what is missing or changed, under
the same keys. It never deletes from the bucket, and a rerun with nothing new
uploads nothing. Objects are compared by content, so any bucket encryption
works; where the ETag can't prove a match (SSE-KMS, multipart uploads) the
object is read back and hashed. The bucket must exist, and the AWS CLI profile
(`realtime-persona`, or `ARCHIL_MIRROR_PROFILE`) needs only `s3:ListBucket` on
it and `s3:GetObject` / `s3:PutObject` on its objects. The copy is a snapshot:
the app still reads and writes Archil.

Secrets in **fnox**: `OPENAI_API_KEY` (required), `ARCHIL_API_KEY` (to store
and list calls) and `MEM0_API_KEY` (memory). Without the Archil or mem0 key,
calls still work, but they are not stored or remembered.

### Web search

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
  `FIRECRAWL_API_KEY` in the server's environment. It isn't listed in
  `fnox.toml`; to keep it in fnox, add a provider and secret entry like the
  others there.
- **The OAuth connection** described in the next section.

ElevenLabs agents also need the `web_search` client tool attached, once, with a
key that has `convai_write`. Without `--apply` the script only shows what would
change:

```bash
fnox exec -- bun run scripts/elevenlabs/web-search-tool.ts --apply
```

### Web tools via Firecrawl MCP (OAuth)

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

## Wiring the real Google Gemini provider

Gemini's Live API is **WebSocket-only** in the browser. The client connects
directly to the v1beta `BidiGenerateContentConstrained` endpoint on
`generativelanguage.googleapis.com`, authenticated by a **single-use ephemeral
auth token** minted server-side at `POST /api/gemini/token` (a plain REST call to
`v1beta/auth_tokens`, like the xAI and OpenAI mint routes). Tokens work only on
the `Constrained` endpoint. The secret `GEMINI_API_KEY` never reaches the client.

The model is **Gemini 4 Live** (`gemini-4-live`), pinned in
`config/realtime-models.json` (`gemini.model`), in its fast default mode: no
`thinkingConfig`, so the session keeps the `turnComplete` lifecycle. Deeper
reasoning (`thinkingLevel` LOW/MEDIUM/HIGH) would need the hook to track
`serverContent.interactionStatus` instead. Proactive audio is always on in this
model: it may choose not to answer audio it judges is not addressed to it (for
example background talk).

Japanese sessions also set `speechConfig.languageCode` to `ja-JP`, as a hint:
the prompt decides the language, and by ear a call set up with `ja-JP` sounds
the same as one switched to Japanese mid-call without it. Switching
language during a connected call doesn't reconnect: the hook sends a
`contextUpdate` with the other language's system instruction, plus a note that
the user just switched language (without it, the history in the old language
keeps winning), and the call carries on with its history. The voice and `languageCode` stay as the call was
set up, since a context update can only change the instruction and tools.

Keep `GEMINI_API_KEY` in **fnox** and run via `fnox exec -- bun run dev` /
`mise run dev`. No `GEMINI_*` values live in `.env` files.

Per-persona config (prebuilt voice, multi-line instructions, opening line,
VAD tuning) lives in the typed module **`lib/realtime/gemini-agent.ts`** — a
shared `BASE` (model + activity detection) plus a per-persona map of Gemini
voice + prompt + greeting, resolved by `resolveGeminiAgent(personaId)`. Voice
casting is auditioned in AI Studio; Gemini's VAD sensitivity knobs are coarse
two-level enums rather than xAI's numeric threshold.

Protocol notes that shape `lib/realtime/use-gemini-session.ts`: mic PCM16
streams as `realtimeInput.audio` with the AudioContext's native rate declared
in the MIME type (Google resamples to 16 kHz); output audio is **fixed 24 kHz**,
so the shared `PlaybackQueue` is constructed with an explicit buffer rate; one
server message can bundle audio + transcriptions + turn flags, so every
`serverContent` field is handled independently; barge-in is server-VAD driven
via `serverContent.interrupted`; and the greeting is elicited through
`realtimeInput.text`, while `clientContent` turns are kept for seeding history.

Pick the **GOOGLE** row under Providers, choose a persona, and press CALL —
it mints a token, opens the WebSocket, sends the persona `setup`, streams both
transcripts (input/output transcription enabled in setup), and grounds answers
with the built-in `googleSearch` tool. Sessions are capped by Google at ~10 min
of connection (15 min audio) — fine for a console call; session resumption is
not wired.

## Wiring the Vercel AI Gateway providers

Two rows run on [Vercel AI Gateway](https://vercel.com/docs/ai-gateway), on one
key: `AI_GATEWAY_API_KEY` in **fnox**, or Settings → PROVIDER KEYS → AI GATEWAY.
The gateway has a different API for each kind of model, so each way of holding a
call has its own row. Both speak English and Japanese, and search the web
through Firecrawl. Audio models from Google, ElevenLabs, xAI, Mistral and OpenAI
are left out, because those have rows of their own.

### VERCEL: speech-to-speech

One model, Meta's `meta/muse-realtime-voice-1.0`, hears and speaks.
`POST /api/gateway/token` mints a single-use token, and the browser opens the
gateway's realtime WebSocket with it (PCM16 @ 24 kHz both ways). The model id is
`gateway.model` in `config/realtime-models.json`; the voices are in
`lib/realtime/gateway-agent.ts`.

### VERCEL CASCADE: STT → LM → TTS

Three models in a chain, each picked under the row in Providers. Any mix of
makers works, and a new pick applies from the next CALL.

| Leg | Models |
| --- | --- |
| STT | AssemblyAI STT 3.7 Agent (default), STT 3.7, Universal 3.6 Pro; Deepgram Flux Multilingual, Flux English |
| LM | Claude Haiku 5.5 (default), DeepSeek V4.1 Flash, Inkling 2 Small, Inkling 2 Mini, Qwen 3.8 27B, Mistral 5 Nano, Nemotron 3.5 Super VL |
| TTS | AssemblyAI TTS 1.1 (default in English), Inworld TTS 2 Flash (default in Japanese), Fish Audio S3 Pro, Deepgram Aura 2, Microsoft MAI Voice 2.1 Flash (English) |

- The speech models and their persona voices are in
  `config/gateway-cascade.json`, the language models in `config/lm-models.json`
  (`"backend": "gateway"`). A model that can't work in the session language isn't
  offered in it.
- The transcriber decides when you have finished speaking. PUSH-TO-TALK and
  INTERRUPTIONS in Settings work on this row.

## Wiring the local KYUTAI provider (full-duplex, on-device)

The **KYUTAI** row runs the same PersonaPlex architecture fully **on-device**:
the [kyutai/personaplex-rl-seamless](https://huggingface.co/kyutai/personaplex-rl-seamless)
RL fine-tune served by our [personaplex-mlx fork](https://github.com/jessearmand/personaplex-mlx)
(`tsubaki-server` branch) at q8 on Apple Silicon. No API key — the browser
connects straight to `ws://localhost:8998/api/chat` (raw PCM16 @ 24 kHz via
`format=pcm`). Start with `mise run personaplex-local`, then `mise run dev`.

Full setup, env overrides, the wire protocol, and the full-duplex rules:
[.claude/skills/kyutai-local-provider/SKILL.md](.claude/skills/kyutai-local-provider/SKILL.md).

## Wiring the Cascade provider (STT → LM → TTS)

The **MISTRAL** row runs a turn-based cascade instead of a single full-duplex
model: **Mistral realtime STT** (via the bun WS proxy in
`scripts/mistral-stt-proxy.ts`) → **`/api/llm`** (catalog-driven, streaming) →
**`/api/tts`** (per clause). Turn boundaries are client-side (Silero VAD, the
Send button, or push-to-talk). `mise run dev` starts everything (secrets in
**fnox**: `MISTRAL_API_KEY`, `HF_TOKEN`, `TINKER_API_KEY`); the LM catalog is
`config/lm-models.json`, the TTS/STT catalog `config/voice-models.json`, and a
fully-local stack runs via `mise run local-stack`.

Full setup, VAD tuning, catalogs, and the local stack:
[.claude/skills/cascade-provider/SKILL.md](.claude/skills/cascade-provider/SKILL.md).

## Architecture

```
app/                       layout (fonts), globals.css (brutalist + orb styles), page (ConversationProvider)
app/api/xai/token/         route handler that mints the xAI ephemeral client-secret
app/api/openai/token/      route handler that mints the OpenAI ephemeral key
app/api/llm/               streaming chat-completion route (catalog-driven backend) for the cascade engine
app/api/tts/               TTS route (per-clause MP3; Mistral or local mlx-audio, catalog-driven)
app/api/stt/               batch STT route (per-turn WAV → local mlx-audio transcription)
app/api/memory/            mem0 recall (pre-call) and ingest (post-call, from the stored ElevenLabs transcript)
app/api/conversations/     conversation history: list the visitor's ElevenLabs calls, read one back
app/styles/                per-view stylesheets imported after globals.css (conversations)
config/lm-models.json      cascade LM catalog (backends + models + default) — edit to switch the model
config/voice-models.json   cascade TTS/STT catalog (cloud/local backends + persona voice map)
config/realtime-models.json  fixed model ids (OpenAI session + mint, ElevenLabs agents' TTS per language, UI labels) — edit to bump
scripts/mistral-stt-proxy.ts  standalone bun WS proxy: browser ↔ Mistral realtime STT (adds Bearer header)
workers/asleep/            Cloudflare Worker: the asleep page while the tunnel is down
components/ui/             ElevenLabs + shadcn components (copied, editable)
components/tsubaki/   app-shell (client boundary), top-bar, nav, the five views,
                           orb-visualizer (hybrid), custom-orb, bars, tools-button,
                           transcript-drawer, scroll-area, primitives, glyphs, tweaks-panel
hooks/                     use-tweaks (localStorage), use-media-query
lib/memory/                mem0 REST + ElevenLabs transcript (server), visitor id, recall framing, use-elevenlabs-memory
lib/conversations/         history types, ElevenLabs list/detail (server), browser client, resume framing
lib/data.ts                personas, providers (with engine discriminator), tools, mock transcript
lib/realtime/              types (CallState, SessionApi), use-realtime-session (dispatcher),
                           use-xai-session (Grok WS engine), xai-audio (PCM16 + playback),
                           xai-agent (per-persona Grok config: voice + prompt + greeting),
                           use-openai-session (gpt-realtime-2.1 WebRTC engine),
                           openai-agent (per-persona OpenAI config: voice + prompt + greeting),
                           realtime-model-config (loads config/realtime-models.json — model ids),
                           use-cascade-session (STT→LM→TTS engine), cascade-agent (per-persona),
                           lm-config (loads config/lm-models.json — backends + model catalog),
                           voice-config (loads config/voice-models.json — TTS/STT backends),
                           mistral-stt (16 kHz capture + realtime-STT client + batch turn recorder),
                           wav (PCM16 WAV encoder for batch STT turns),
                           silero-vad (Silero VAD v5 via onnxruntime-web for turn detection)
```

The `useRealtimeSession` hook owns the call state machine. It always calls
`useConversation` (rules of hooks) but only lets it drive state when the active
provider is ElevenLabs; otherwise the mocked timers own the lifecycle.

## License

This project is licensed under the Mozilla Public License, version 2.0 ([LICENSE](LICENSE) or <https://www.mozilla.org/MPL/2.0/>).
