# VERCEL and VERCEL CASCADE (Vercel AI Gateway)

Two rows run on [Vercel AI Gateway](https://vercel.com/docs/ai-gateway), on one
key: `AI_GATEWAY_API_KEY`, saved in Settings → PROVIDER KEYS → AI GATEWAY or kept
in **fnox**. `fnox.toml` has no entry for it yet: add a provider and a secret like
the others there, or `fnox exec` won't load it.

The gateway has a different API for each kind of model, so each way of holding a
call has its own row. Both speak English and Japanese, and search the web
through [Firecrawl](../web-search.md). Audio models from Google, ElevenLabs, xAI,
Mistral and OpenAI are left out, because those have rows of their own.

## VERCEL: speech-to-speech

One model, Meta's `meta/muse-realtime-voice-1.0`, hears and speaks.
`POST /api/gateway/token` mints a single-use token, and the browser opens the
gateway's realtime WebSocket with it (PCM16 @ 24 kHz both ways). The model id is
`gateway.model` in `config/realtime-models.json`; the voices are in
`lib/realtime/gateway-agent.ts`.

## VERCEL CASCADE: STT → LM → TTS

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
