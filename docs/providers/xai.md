# XAI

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

## Related

- [xAI Grok voice: local notes](../xai-voice-agent-api.md): the session fields we
  send, and behavior found by testing.
