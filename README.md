# TSUBAKI — realtime voice console

[![Oxc](https://github.com/jessearmand/subaki-realtime/actions/workflows/oxc.yml/badge.svg)](https://github.com/jessearmand/subaki-realtime/actions/workflows/oxc.yml)
[![Build](https://github.com/jessearmand/subaki-realtime/actions/workflows/build.yml/badge.svg)](https://github.com/jessearmand/subaki-realtime/actions/workflows/build.yml)
[![CodeQL](https://github.com/jessearmand/subaki-realtime/actions/workflows/codeql.yml/badge.svg)](https://github.com/jessearmand/subaki-realtime/actions/workflows/codeql.yml)
[![License: MPL 2.0](https://img.shields.io/badge/License-MPL_2.0-brightgreen.svg)](LICENSE)

A brutalist inspired design of realtime voice console inspired by [古椿の霊](https://grokipedia.com/page/furutsubaki_no_rei) a yokai (妖怪) in Japanese folklore, made with Claude Design, and built from **ElevenLabs UI** primitives.

Four screens — Sessions (voice interaction), Personas, Providers, Settings
— with a full call lifecycle (idle → connecting → listening → speaking → interrupted → ended).

Multi-provider by design: the UI binds to a provider-agnostic session adapter.
Every row under [Providers](#providers) drives a real engine.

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
with the server) so the cascade engine works out of the box — see
[MISTRAL](docs/providers/mistral.md).

The default fnox profile holds only the app's provider keys.
`CLAUDE_CODE_OAUTH_TOKEN` (remote-control / CI use of Claude Code) sits in a
separate `remote` profile — run `fnox -P remote exec -- <cmd>` when you need it.
Keeping it out of the default profile matters: an OAuth token in the environment
overrides Claude Code's stored Claude Max login, so `fnox exec -- claude` would
otherwise silently authenticate as a token instead of your subscription.

Other scripts:

```bash
bun run lint       # oxlint
bun run fmt        # oxfmt (write)
bun run build      # production build
```

## Serving it behind Cloudflare Access

`mise run serve` serves a production build from your own machine through a
Cloudflare Tunnel, with Cloudflare Access in front. Setup, the page shown while the
tunnel is down, and how saved provider keys are protected:
[docs/cloudflare-access.md](docs/cloudflare-access.md).

## Providers

Pick a row under Providers, choose a persona, and press CALL. Each key goes in
**fnox** or in Settings → PROVIDER KEYS (which needs a
[master key](docs/cloudflare-access.md#one-time-setup) on the server); without it, that row's CALL says which one
is missing and the rest of the app still works.

| Row | How it connects | Key | Guide |
| --- | --- | --- | --- |
| **XAI** (default) | WebSocket | `XAI_API_KEY` | [xai.md](docs/providers/xai.md) |
| **OPENAI** | WebRTC | `OPENAI_API_KEY` | [openai.md](docs/providers/openai.md) |
| **OPENAI LIVE** | WebRTC, full duplex | `OPENAI_API_KEY` | [openai-live.md](docs/providers/openai-live.md) |
| **ELEVENLABS** | WebRTC, one platform agent per persona | `ELEVENLABS_API_KEY` | [elevenlabs.md](docs/providers/elevenlabs.md) |
| **GOOGLE** | WebSocket (Gemini Live) | `GEMINI_API_KEY` | [gemini.md](docs/providers/gemini.md) |
| **MISTRAL** | STT → LM → TTS, cloud or local | `MISTRAL_API_KEY`, `HF_TOKEN`, `TINKER_API_KEY` | [mistral.md](docs/providers/mistral.md) |
| **VERCEL** | WebSocket through Vercel AI Gateway | `AI_GATEWAY_API_KEY` | [vercel-ai-gateway.md](docs/providers/vercel-ai-gateway.md) |
| **VERCEL CASCADE** | STT → LM → TTS through Vercel AI Gateway | `AI_GATEWAY_API_KEY` | [vercel-ai-gateway.md](docs/providers/vercel-ai-gateway.md#vercel-cascade-stt--lm--tts) |
| **KYUTAI** | Local WebSocket, full duplex on Apple Silicon | none | [kyutai.md](docs/providers/kyutai.md) |

Shared by several rows:

- [Web search](docs/web-search.md): built in on some rows, Firecrawl on the others.
- [Memory and conversation history](docs/memory-and-history.md): ELEVENLABS and
  OPENAI LIVE.

## Architecture

```
app/                       layout (fonts), globals.css (brutalist + orb styles), page (ConversationProvider)
app/api/xai/token/         route handler that mints the xAI ephemeral client-secret
app/api/openai/token/      route handler that mints the OpenAI ephemeral key
app/api/llm/               streaming chat-completion route (catalog-driven backend) for the cascade engine
app/api/gateway/           Vercel AI Gateway: single-use WebSocket tokens, and speech for VERCEL CASCADE
app/api/tts/               TTS route (per-clause MP3; Mistral or local mlx-audio, catalog-driven)
app/api/stt/               batch STT route (per-turn WAV → local mlx-audio transcription)
app/api/memory/            mem0 recall (pre-call) and ingest (post-call, from the stored ElevenLabs transcript)
app/api/conversations/     conversation history: list the visitor's ElevenLabs calls, read one back
app/styles/                per-view stylesheets imported after globals.css (conversations)
config/lm-models.json      cascade LM catalog (backends + models + default) — edit to switch the model
config/gateway-cascade.json  VERCEL CASCADE speech catalog (STT/TTS models + persona voices)
config/voice-models.json   cascade TTS/STT catalog (cloud/local backends + persona voice map)
config/realtime-models.json  fixed model ids (OpenAI session + mint, ElevenLabs agents' TTS per language, UI labels) — edit to bump
scripts/mistral-stt-proxy.ts  standalone bun WS proxy: browser ↔ Mistral realtime STT (adds Bearer header)
workers/asleep/            Cloudflare Worker: the asleep page while the tunnel is down
docs/                      setup guides (providers/, Cloudflare Access, web search, memory) and background notes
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

The `useRealtimeSession` hook owns the call state machine. It mounts every engine
hook (rules of hooks), and only the one the active provider names drives state.

## License

This project is licensed under the Mozilla Public License, version 2.0 ([LICENSE](LICENSE) or <https://www.mozilla.org/MPL/2.0/>).
