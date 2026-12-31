# ELEVENLABS

Keep `ELEVENLABS_API_KEY` in **fnox**, or save it in Settings → PROVIDER KEYS.
The fallback agent, for a persona without one of its own, is
`NEXT_PUBLIC_ELEVENLABS_AGENT_ID` in `mise.toml`. Agent ids aren't secret.

Each CALL asks `POST /api/elevenlabs/token` for a short-lived WebRTC token for
the persona's agent, so once the agents require auth only a signed-in user can
start a call. `fnox exec -- bun run scripts/elevenlabs/require-auth.ts --apply`
turns `enable_auth` on for every agent the app opens (needs `convai_write`);
without `--apply` it only shows what would change. Without an ElevenLabs key on
the server, a public agent still opens with its id alone.

Then pick the **ELEVENLABS** row under Providers and press CALL — it grants the
mic, streams a live transcript, and drives the orb/bars from real audio.

## Per-persona agents

ElevenLabs keeps the whole persona server-side, so each Tsubaki persona gets its
own platform agent, one per language (`tsubaki-<id>` and `tsubaki-<id>-ja`). The
versioned source of truth (prompts, voice casting, turn eagerness, TTS speed) is
**`scripts/elevenlabs/gen-agent-configs.ts`** — the ElevenLabs counterpart of `lib/realtime/xai-agent.ts`. The CLI project itself
(`agents.json`, `agent_configs/`) stays gitignored at the repo root.

From the repo root, with an API key that has the `convai_write` scope (the CLI's
stored `elevenlabs auth login` or `fnox exec`):

```bash
bun run scripts/elevenlabs/gen-agent-configs.ts       # regenerate agent_configs/tsubaki-*.json
fnox exec -- bash scripts/elevenlabs/create-agents.sh # create the 7 agents, print their IDs
fnox exec -- bash scripts/elevenlabs/create-agents-ja.sh # the 7 Japanese agents
```

Paste the printed IDs into `PERSONA_AGENT_IDS` (`PERSONA_AGENT_IDS_JA`) in
`lib/realtime/elevenlabs-agent.ts`; the selected persona then picks its agent,
falling back to `NEXT_PUBLIC_ELEVENLABS_AGENT_ID` for unmapped personas.

The casting draws from the shared voice library (`GET /v1/shared-voices`);
the voices are added to the workspace (one per persona, keeping their catalog
voice IDs) by the scripts below. Run them before creating the agents.

```bash
fnox exec -- bash scripts/elevenlabs/cast-voices.sh
fnox exec -- bash scripts/elevenlabs/cast-voices-ja.sh
```

This needs the `add_voice_from_voice_library` scope on the key. Audition by
ear and recast freely — edit `voiceId` in the generator, regenerate, and
`elevenlabs agents push`.

## Related

- [Memory and conversation history](../memory-and-history.md): what the persona
  remembers between calls, and continuing an old one.
- [Web search](../web-search.md): attaching the `web_search` tool to the agents.
