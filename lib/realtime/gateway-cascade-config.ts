// Model catalog of the VERCEL CASCADE row: which speech-to-text, language and
// text-to-speech models it offers, and the persona voices of each speech model.
// The data is config/gateway-cascade.json (language models: the `gateway`
// backend in config/lm-models.json). Client-safe: ids only, no secrets. The
// server routes check a requested model against the same catalog.

import catalog from "@/config/gateway-cascade.json";
import type { Lang } from "@/lib/lang";
import { lmModelsForEngine, type LmModel } from "./lm-config";

interface VoiceLegModel {
  /** Gateway model id, `maker/model`. */
  id: string;
  /** Shown in the picker. */
  label: string;
  /** Session languages it works in. */
  langs: Lang[];
}

export interface GatewaySttModel extends VoiceLegModel {
  /** Tell the model (Deepgram's) which language to expect. */
  languageHint?: boolean;
}

export interface GatewayTtsModel extends VoiceLegModel {
  /** The request has to name the language. */
  sendLanguage?: boolean;
  /** Persona id → voice, per language. */
  voices: Partial<Record<Lang, Record<string, string>>>;
  /** Display names, where the voice id is opaque. */
  voiceNames?: Record<string, string>;
}

interface Leg<M> {
  default: Record<Lang, string>;
  models: M[];
}

const CONFIG = catalog as unknown as {
  stt: Leg<GatewaySttModel>;
  lm: { default: string };
  tts: Leg<GatewayTtsModel>;
};

export const GATEWAY_STT_MODELS = CONFIG.stt.models;
export const GATEWAY_TTS_MODELS = CONFIG.tts.models;
export const GATEWAY_LM_MODELS = lmModelsForEngine("gateway-cascade");

export const GATEWAY_LEGS = ["stt", "lm", "tts"] as const;
export type GatewayLeg = (typeof GATEWAY_LEGS)[number];

/** The visitor's own choices. A leg left out runs on its default. */
export type GatewayPicks = Partial<Record<GatewayLeg, string>>;

export interface GatewayCascadeModels {
  stt: GatewaySttModel;
  lm: LmModel;
  tts: GatewayTtsModel;
}

function pickLeg<M extends VoiceLegModel>(leg: Leg<M>, id: string | undefined, lang: Lang): M {
  const speaks = leg.models.filter((m) => m.langs.includes(lang));
  return (
    speaks.find((m) => m.id === id) ?? speaks.find((m) => m.id === leg.default[lang]) ?? speaks[0]
  );
}

function lmModelsFor(lang: Lang): LmModel[] {
  return GATEWAY_LM_MODELS.filter((m) => m.langs?.includes(lang) ?? true);
}

/**
 * The models a call runs on. A choice that has left the catalog, or doesn't
 * work in this language, gives way to the default.
 */
export function resolveGatewayCascade(picks: GatewayPicks, lang: Lang): GatewayCascadeModels {
  const lms = lmModelsFor(lang);
  const lm = (id?: string) => lms.find((m) => m.id === id);
  return {
    stt: pickLeg(CONFIG.stt, picks.stt, lang),
    lm: lm(picks.lm) ?? lm(CONFIG.lm.default) ?? lms[0],
    tts: pickLeg(CONFIG.tts, picks.tts, lang),
  };
}

/** What the picker lists for one leg in this language. */
export function gatewayLegModels(leg: GatewayLeg, lang: Lang): { id: string; label: string }[] {
  if (leg === "lm") return lmModelsFor(lang);
  const models: VoiceLegModel[] = leg === "stt" ? GATEWAY_STT_MODELS : GATEWAY_TTS_MODELS;
  return models.filter((m) => m.langs.includes(lang));
}

/** The persona's voice on a speech model; an uncast persona gets the model's first. */
export function gatewayTtsVoice(
  model: GatewayTtsModel,
  personaId: string | undefined,
  lang: Lang,
): string | undefined {
  const voices = model.voices[lang];
  if (!voices) return undefined;
  return (personaId && voices[personaId]) || Object.values(voices)[0];
}

/** A voice id as shown to people ("aai-kanon" → "Kanon"). */
export function gatewayVoiceName(model: GatewayTtsModel, voice: string): string {
  const name = model.voiceNames?.[voice] ?? voice.replace(/^(aai|en-US|en-GB)-/, "");
  return name.charAt(0).toUpperCase() + name.slice(1);
}
