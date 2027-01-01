# OPENAI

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
transcripts (whisper for input). The mic is silenced while the agent speaks, so on
speakers it can't answer itself; turn on INTERRUPTIONS in Settings to talk over it.
Without `OPENAI_API_KEY` set, CALL shows a clear "OPENAI_API_KEY is not set"
caption instead of connecting.

## Related

- [Web search](../web-search.md): this row searches through Firecrawl, by API key
  or by the MCP server.
