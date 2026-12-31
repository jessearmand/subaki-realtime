# OPENAI LIVE (GPT-Live)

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

Secrets in **fnox**: `OPENAI_API_KEY` (required), `ARCHIL_API_KEY` (to store
and list calls) and `MEM0_API_KEY` (memory). Without the Archil or mem0 key,
calls still work, but they are not stored or remembered.

## Related

- [Memory and conversation history](../memory-and-history.md): what is stored,
  continuing a call, and copying stored calls to S3.
