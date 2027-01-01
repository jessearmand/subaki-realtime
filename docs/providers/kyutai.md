# KYUTAI (full-duplex, on-device)

The **KYUTAI** row runs the PersonaPlex architecture fully **on-device**:
the [kyutai/personaplex-rl-seamless](https://huggingface.co/kyutai/personaplex-rl-seamless)
RL fine-tune served by our [personaplex-mlx fork](https://github.com/jessearmand/personaplex-mlx)
(`tsubaki-server` branch) at q8 on Apple Silicon. No API key — the browser
connects straight to `ws://localhost:8998/api/chat` (raw PCM16 @ 24 kHz via
`format=pcm`). Start with `mise run personaplex-local`, then `mise run dev`.

Full setup, env overrides, the wire protocol, and the full-duplex rules:
[.claude/skills/kyutai-local-provider/SKILL.md](../../.claude/skills/kyutai-local-provider/SKILL.md).

Background: [PersonaPlex local inference](../personaplex-local-inference.md).
