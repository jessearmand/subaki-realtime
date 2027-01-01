# GOOGLE (Gemini Live)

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
