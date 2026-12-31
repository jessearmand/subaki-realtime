# MISTRAL (cascade: STT → LM → TTS)

The **MISTRAL** row runs a turn-based cascade instead of a single full-duplex
model: **Mistral realtime STT** (via the bun WS proxy in
`scripts/mistral-stt-proxy.ts`) → **`/api/llm`** (catalog-driven, streaming) →
**`/api/tts`** (per clause). Turn boundaries are client-side (Silero VAD, the
Send button, or push-to-talk). `mise run dev` starts everything (secrets in
**fnox**: `MISTRAL_API_KEY`, `HF_TOKEN`, `TINKER_API_KEY`); the LM catalog is
`config/lm-models.json`, the TTS/STT catalog `config/voice-models.json`, and a
fully-local stack runs via `mise run local-stack`.

Full setup, VAD tuning, catalogs, and the local stack:
[.claude/skills/cascade-provider/SKILL.md](../../.claude/skills/cascade-provider/SKILL.md).

Background: [Voxtral local inference](../voxtral-local-inference.md).
