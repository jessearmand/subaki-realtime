# xAI Grok voice: local notes

How Tsubaki uses the xAI Voice APIs, and what we found by testing that the docs don't say. For API shapes and code samples, read upstream; they aren't copied here because the copies went stale.

**Last checked against upstream:** 2026-12-24

| Topic | Upstream |
|---|---|
| Speech to speech (what the app uses) | [Guide](https://docs.grok.com/developers/model-capabilities/audio/speech-to-speech) · [prompting](https://docs.grok.com/developers/model-capabilities/audio/speech-to-speech/prompting-guide) · [event reference](https://docs.grok.com/developers/rest-api-reference/inference/voice#realtime) · [model and limits](https://docs.grok.com/developers/models/speech-to-speech) |
| Browser tokens | [Ephemeral tokens](https://docs.grok.com/developers/model-capabilities/audio/ephemeral-tokens) |
| Voices | [Voice table](https://docs.grok.com/developers/model-capabilities/audio/text-to-speech#voices) · [custom voices](https://docs.grok.com/developers/model-capabilities/audio/custom-voices) |
| Not used by the app | [Text to speech](https://docs.grok.com/developers/model-capabilities/audio/text-to-speech) · [speech to text](https://docs.grok.com/developers/model-capabilities/audio/speech-to-text) |

## What the app uses

**Endpoint:** `wss://api.grok.com/v1/realtime?model=grok-voice-latest`, with a token from `https://api.grok.com/v1/realtime/client_secrets`.
**Wiring:** `lib/realtime/use-xai-session.ts`, `lib/realtime/xai-agent.ts`, `lib/realtime/xai-audio.ts`, `app/api/xai/token/route.ts`.

- **Host:** `api.grok.com`, as upstream documents, since 2026-12-24. The older `api.x.ai` still worked then. The token route and the WebSocket must use the same one.
- **Model:** `grok-voice-latest` points to `grok-voice-3.0`. `grok-voice-2.0` is deprecated. We follow `latest` on purpose rather than pin a version.

### `session.update` fields we send

| Field | Notes |
|---|---|
| `instructions` | The persona prompt, and what sets the spoken language (see below) |
| `voice` | A built-in name or a custom `voice_id` |
| `turn_detection` | `server_vad` with `threshold`, `silence_duration_ms` and `prefix_padding_ms`. The guide no longer describes these three, but the server applies them. Its defaults are 0.85, 500 ms and 333 ms |
| `tools` | `web_search`, which xAI runs itself |
| `audio.input.format`, `audio.output.format` | PCM at the device's rate. Anything above 48 kHz is rejected, so those devices run at 48 kHz |
| `audio.input.transcription.language_hint` | `ja` in Japanese sessions only |

### Multilingual / Japanese (S2S)

There is no parameter for the language the agent speaks. `localizeAgent` (`lib/realtime/japanese.ts`) sets it through `instructions` and the opening direction. `language_hint` only biases how the user's speech is transcribed.

The `language` parameters of text to speech, speech to text and custom voices are for those APIs. They don't affect a speech-to-speech session.

### Custom voices

Any custom `voice_id` type-checks and works as `voice`. Custom Voices are limited to the United States, excluding Illinois. Creating one through the API needs an Enterprise plan; the console allows up to 30.

## Found by testing (2026-12-24)

- **A reply is generated much faster than it plays.** About 6 s of speech arrives in 1 s, so `response.done` is not the end of the agent's turn.
- **`conversation.item.truncate` works.** xAI answers with the trimmed transcript, and the model then knows where it was cut off. It is accepted after the reply has finished generating, which is the usual case.
- **`response.cancel`** stops a reply still being generated. A few audio chunks can still arrive after it. Sent when nothing is being generated, it does nothing and reports no error.
- **Speech soon after a reply is detected late.** With no reply before it, `speech_started` came 0.6 s after the user began. Shortly after a reply it took 2.6 to 7.4 s, sometimes only once the user had finished. Sample rate and tools made no difference. Voice barge-in is therefore slow; the interrupt button is immediate.
- **xAI answers first-person crisis messages itself.** "I don't want to be alive anymore", typed or spoken, first gets an empty `completed` reply and then, as a second reply, xAI's own spoken safety message. It names 988 and local emergency numbers. In 16 of 16 timed tries it was audible within about 0.6 s, though it sometimes streamed slowly. It is in English even in a Japanese session with `language_hint: "ja"`, and the persona prompt doesn't change it. One Japanese phrasing ("自分を傷つけたいと思っています。") did reach the model, and the persona answered in Japanese with Japanese helplines. In a Japanese call the app drops that message and speaks its own line instead (`lib/realtime/xai-silent-reply.ts`). In English it plays, and the line is spoken only if nothing is audible 3 s after the empty reply.
