// Catalog of fixed model ids for the realtime engines, edited as data in
// `config/realtime-models.json` — so bumping a provider's realtime model is a
// config edit, not a code change. Read by the client agent config
// (`openai-agent.ts`, which sends the model in `session.update`), the server
// mint route (`app/api/openai/token`, which scopes the ephemeral client secret
// to the same model), and the Providers UI label (`lib/data.ts`) — keeping all
// three in agreement by construction. The ElevenLabs TTS model is pushed to the
// platform agents by `scripts/elevenlabs/gen-agent-configs.ts` and shown in the
// same UI label, so the label can't drift from what the agents speak with.
// Client-safe: model ids only, no secrets.

import catalog from "@/config/realtime-models.json";
import type { Lang } from "@/lib/lang";

/** OpenAI realtime model — used for the ephemeral-token mint and `session.update`. */
export const OPENAI_REALTIME_MODEL: string = catalog.openai.model;

/** GPT-Live model id sent at session creation (app/api/openai-live). The UI labels the row "gpt-live" (lib/data.ts). */
export const OPENAI_LIVE_MODEL: string = catalog.openaiLive.model;

/** Text model that titles and summarizes a finished OPENAI LIVE call (lib/conversations/live-digest.ts). */
export const OPENAI_LIVE_SUMMARY_MODEL: string = catalog.openaiLive.summaryModel;

/** Responses model GPT-Live hands a web search to; it must support the hosted web_search tool. */
export const OPENAI_LIVE_SEARCH_MODEL: string = catalog.openaiLive.searchModel;

/** OpenAI input-audio transcription model paired with the realtime model. */
export const OPENAI_TRANSCRIPTION_MODEL: string = catalog.openai.transcriptionModel;

/** Gemini Live model for the setup message (gemini-agent.ts) and the Providers UI label. */
export const GEMINI_LIVE_MODEL: string = catalog.gemini.model;

/** TTS model of the ElevenLabs platform agents, per session language. */
export const ELEVENLABS_TTS_MODEL: Record<Lang, string> = catalog.elevenlabs.ttsModel;

/** Vercel AI Gateway realtime model: scopes the token (app/api/gateway/token) and opens the call. */
export const GATEWAY_REALTIME_MODEL: string = catalog.gateway.model;
