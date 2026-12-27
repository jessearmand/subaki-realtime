// VERCEL row agent configuration: which voice each persona has on Meta's Muse,
// the gateway's realtime model, and the session it opens.
//
// The prompts and opening directions are the condensed ones in xai-agent.ts:
// one short document per persona is enough for both. Only the casting is this
// engine's own. Muse's voices each speak one language natively, so the cast is
// per language.

import type { Lang } from "@/lib/lang";
import { GATEWAY_REALTIME_MODEL } from "./realtime-model-config";
import { resolveXaiAgent } from "./xai-agent";

// A first casting from Meta's voice descriptions, not yet auditioned. Recast by ear.
const PERSONA_VOICES: Record<Lang, Record<string, string>> = {
  en: {
    aria: "apricot",
    onyx: "canyon",
    sage: "almanac",
    nova: "bell",
    echo: "blanket",
    cipher: "moon",
    vesper: "cello",
  },
  ja: {
    aria: "magnolia",
    onyx: "andes",
    sage: "hawk",
    nova: "lamp",
    echo: "orchard",
    cipher: "cinder",
    vesper: "spring",
  },
};
const DEFAULT_VOICE: Record<Lang, string> = { en: "jade", ja: "magnolia" };

export function gatewayVoice(personaId: string | undefined, lang: Lang): string {
  return (personaId && PERSONA_VOICES[lang][personaId]) || DEFAULT_VOICE[lang];
}

/** The pauses Muse accepts as the end of a turn. */
const SILENCE_MS = [200, 400, 600, 800, 1000];
const DEFAULT_SILENCE_MS = 800;

function nearestSilence(ms: number): number {
  return SILENCE_MS.reduce((best, x) => (Math.abs(x - ms) < Math.abs(best - ms) ? x : best));
}

export interface GatewayAgentConfig {
  lang: Lang;
  model: string;
  voice: string;
  instructions: string;
  /** Elicits the opening line; the visitor never sees it. */
  firstMessage: string;
  /** How long the visitor must pause before the persona answers. */
  silenceDurationMs: number;
}

export function resolveGatewayAgent(personaId?: string, lang: Lang = "en"): GatewayAgentConfig {
  const { instructions, firstMessage, turnDetection } = resolveXaiAgent(personaId, lang);
  return {
    lang,
    model: GATEWAY_REALTIME_MODEL,
    voice: gatewayVoice(personaId, lang),
    instructions,
    firstMessage,
    silenceDurationMs: nearestSilence(turnDetection.silence_duration_ms ?? DEFAULT_SILENCE_MS),
  };
}

// Muse takes no function tools. It can delegate a question to the client, which
// answers with text; the prompt says what to delegate.
const WEB_SEARCH_RULE: Record<Lang, string> = {
  en:
    "You can search the web by delegating. For news, weather, prices, schedules or anything " +
    "recent, always delegate a web search, then answer briefly from the results and never read " +
    "a URL aloud. Don't delegate greetings, small talk or questions about yourself.",
  ja:
    "あなたは委任によってウェブを検索できる。ニュース、天気、価格、予定、最近の出来事を聞かれたら、" +
    "必ずウェブ検索を委任し、結果から日本語で短く答える。URL は読み上げない。" +
    "挨拶、雑談、自分自身についての質問では委任しない。",
};

/** The `config` of the `session-update`. Muse accepts only one, as the first event. */
export function gatewaySessionConfig(agent: GatewayAgentConfig, webSearch: boolean) {
  return {
    instructions: webSearch
      ? `${WEB_SEARCH_RULE[agent.lang]}\n\n${agent.instructions}`
      : agent.instructions,
    voice: agent.voice,
    turnDetection: { type: "server-vad", silenceDurationMs: agent.silenceDurationMs },
    inputAudioTranscription: {},
    ...(webSearch && { providerOptions: { meta: { delegation: { type: "client" } } } }),
  };
}
