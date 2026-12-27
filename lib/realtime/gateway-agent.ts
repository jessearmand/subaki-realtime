// Vercel AI Gateway agent configuration: which voice each persona has on the
// gateway's realtime model, and the session it opens.
//
// The prompts and opening directions are the condensed ones in xai-agent.ts:
// this model, too, wants a short prompt, and one document per persona is
// enough for both. Only the casting is this engine's own.
//
// Voices are the model's built-in ones. The gateway calls ElevenLabs with
// Vercel's account, so the library voices cast for the platform agents
// (scripts/elevenlabs/gen-agent-configs.ts) are refused here with
// `invalid_voice_id`: 12 of the 14 were when tested. Bringing your own
// ElevenLabs key to the gateway (BYOK) should open them; that is untested.

import { WEB_SEARCH_PARAMETERS, WEB_SEARCH_TOOL_NAME } from "@/lib/firecrawl/config";
import type { Lang } from "@/lib/lang";
import { GATEWAY_SAMPLE_RATE } from "./gateway-protocol";
import { GATEWAY_REALTIME_MODEL } from "./realtime-model-config";
import { resolveXaiAgent } from "./xai-agent";

export type GatewayVoice =
  | "brian"
  | "chris"
  | "george"
  | "jessica"
  | "liam"
  | "lily"
  | "matilda"
  | "michael"
  | "sarah"
  | "will"
  | (string & {});

// A first casting, not yet auditioned. Recast by ear.
const PERSONA_VOICES: Record<string, GatewayVoice> = {
  aria: "sarah",
  onyx: "brian",
  sage: "chris",
  nova: "jessica",
  echo: "matilda",
  cipher: "george",
  vesper: "lily",
};
const DEFAULT_VOICE: GatewayVoice = "sarah";

export interface GatewayAgentConfig {
  lang: Lang;
  model: string;
  voice: GatewayVoice;
  instructions: string;
  /** Elicits the opening line, as a user message the visitor never sees. */
  firstMessage: string;
  /** Helps transcribe the visitor; it doesn't set the language of the replies. */
  transcriptionLanguage?: string;
}

export function resolveGatewayAgent(personaId?: string, lang: Lang = "en"): GatewayAgentConfig {
  const { instructions, firstMessage, languageHint } = resolveXaiAgent(personaId, lang);
  return {
    lang,
    model: GATEWAY_REALTIME_MODEL,
    voice: (personaId && PERSONA_VOICES[personaId]) || DEFAULT_VOICE,
    instructions,
    firstMessage,
    transcriptionLanguage: languageHint,
  };
}

const WEB_SEARCH_TOOL = {
  type: "function",
  name: WEB_SEARCH_TOOL_NAME,
  description:
    "Search the live web. Always call this for news, weather, prices, schedules and anything recent.",
  parameters: WEB_SEARCH_PARAMETERS,
} as const;

// What makes this model search. It weighs the start of the prompt most: with the
// rule after the persona, or with only a tool description, it said a tree can't
// know the news, or promised to look and didn't. In Japanese calls the rule has
// to be in Japanese. Asked for the news, the mini model then searched 8 of 8
// times in English and 12 of 16 in Japanese; the max model, 16 of 16 in Japanese.
const WEB_SEARCH_RULE: Record<Lang, string> = {
  en:
    "TOOLS: You are connected to the internet through the web_search tool. For news, weather, " +
    "prices, schedules or anything recent, your reply must be a web_search call with no speech " +
    "before it. Then answer briefly from the results, in the language of the conversation, and " +
    "never read a URL aloud. Don't call it for greetings, small talk or questions about yourself.",
  ja:
    "ツール: あなたは web_search ツールでインターネットにつながっている。ニュース、天気、価格、予定、" +
    "最近の出来事を聞かれたら、何も話さずに、まず必ず web_search を呼び出すこと。「調べます」と言うだけで" +
    "終えない。結果を見ずに内容を作らない。結果が届いたら日本語で短く答え、URL は読み上げない。" +
    "挨拶、雑談、自分自身についての質問では呼び出さない。",
};

/**
 * The `config` of a `session-update`. A call opens without web search and turns
 * it on after the greeting, because offered the tool from the start, the model
 * often searched before it said hello.
 */
export function gatewaySessionConfig(agent: GatewayAgentConfig, webSearch: boolean) {
  const format = { type: "audio/pcm", rate: GATEWAY_SAMPLE_RATE };
  return {
    instructions: webSearch
      ? `${WEB_SEARCH_RULE[agent.lang]}\n\n${agent.instructions}`
      : agent.instructions,
    voice: agent.voice,
    inputAudioFormat: format,
    outputAudioFormat: format,
    // Sent even when empty: this is what asks for the visitor's transcript.
    inputAudioTranscription: agent.transcriptionLanguage
      ? { language: agent.transcriptionLanguage }
      : {},
    // ElevenLabs' realtime models don't support server-vad.
    turnDetection: { type: "semantic-vad" },
    ...(webSearch && { tools: [WEB_SEARCH_TOOL] }),
  };
}
