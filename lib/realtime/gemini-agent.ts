// Gemini Live agent configuration — the source of truth for what each persona
// sounds and behaves like on the real Gemini Live voice engine.
//
// Same shape and philosophy as xai-agent.ts: shared transport settings in BASE,
// per-persona overrides for voice + prompt + greeting, merged by
// `resolveGeminiAgent(personaId)`. Prompts are the condensed Furutsubaki
// manifestations (docs/persona-architecture.md); the OpenAI module remains the
// reference implementation.
//
// Voice casting is by ear, in the Gemini 4 Live voice library (AI Studio →
// Live → Voice). Don't cast from the library's descriptions or tags: several
// don't match how the voice sounds (Zali is listed "warm and empathetic" but
// reads as Vesper's cool noir; Olin is filed under Masculine but sounds
// feminine). Every persona keeps one voice in both languages; the library has
// no Japanese-specific voices, even with a paid key linked.
import { SHARED_PERSONA_PROMPT as SHARED } from "./shared-persona-prompt";
import { localizeAgent } from "./japanese";
import { GEMINI_LIVE_MODEL } from "./realtime-model-config";
import type { Lang } from "@/lib/lang";

// Prebuilt Gemini Live voices (native-audio roster); `(string & {})` keeps
// autocomplete while admitting new voice names without a type change.
export type GeminiVoice =
  | "Puck"
  | "Charon"
  | "Kore"
  | "Fenrir"
  | "Aoede"
  | "Leda"
  | "Orus"
  | "Zephyr"
  | "Achernar"
  | "Achird"
  | "Algenib"
  | "Algieba"
  | "Alnilam"
  | "Autonoe"
  | "Callirrhoe"
  | "Despina"
  | "Enceladus"
  | "Erinome"
  | "Gacrux"
  | "Iapetus"
  | "Laomedeia"
  | "Pulcherrima"
  | "Rasalgethi"
  | "Sadachbia"
  | "Sadaltager"
  | "Schedar"
  | "Sulafat"
  | "Umbriel"
  | "Vindemiatrix"
  | "Zubenelgenubi"
  // Gemini 4 Live library voices cast here.
  | "Elio"
  | "Knox"
  | "Nika"
  | "Tari"
  | "Tavi"
  | "Zali"
  | (string & {});

/** Gemini's VAD knobs (`realtimeInputConfig.automaticActivityDetection`). Unlike
 * xAI's numeric threshold, start/end sensitivity are coarse two-level enums. */
export interface GeminiActivityDetection {
  startOfSpeechSensitivity: "START_SENSITIVITY_LOW" | "START_SENSITIVITY_HIGH";
  endOfSpeechSensitivity: "END_SENSITIVITY_LOW" | "END_SENSITIVITY_HIGH";
  /** Audio kept before detected speech start, so first words aren't clipped. */
  prefixPaddingMs: number;
  /** How long the user must stay silent before the server ends their turn. */
  silenceDurationMs: number;
}

export interface GeminiAgentConfig {
  /** Live model for the setup message (`models/<model>`). */
  model: string;
  /** A prebuilt Gemini voice name. */
  voice: GeminiVoice;
  /** System prompt sent in `setup.systemInstruction`. */
  instructions: string;
  /** Prompt that elicits the agent's opening line (sent as realtimeInput text). */
  firstMessage: string;
  /** Turn-taking tuning, passed through to `automaticActivityDetection`. */
  activityDetection: GeminiActivityDetection;
  /**
   * BCP-47 code for `speechConfig.languageCode`, or undefined to leave the
   * spoken language to the prompt. Set at setup only: a mid-call context
   * update can swap the prompt but not this.
   */
  languageCode?: string;
}

// VAD presets matched to persona pacing, translated from the xAI numeric
// presets: a HIGH start sensitivity hears soft openings (xAI threshold ≤0.6),
// LOW demands clearer speech (xAI 0.85); a HIGH end sensitivity ends turns
// quickly (snappy personas), LOW tolerates thinking pauses.
const VAD_SNAPPY: GeminiActivityDetection = {
  startOfSpeechSensitivity: "START_SENSITIVITY_LOW",
  endOfSpeechSensitivity: "END_SENSITIVITY_HIGH",
  prefixPaddingMs: 300,
  silenceDurationMs: 480,
};
const VAD_RELAXED: GeminiActivityDetection = {
  startOfSpeechSensitivity: "START_SENSITIVITY_HIGH",
  endOfSpeechSensitivity: "END_SENSITIVITY_LOW",
  prefixPaddingMs: 400,
  silenceDurationMs: 900,
};
const VAD_PATIENT: GeminiActivityDetection = {
  startOfSpeechSensitivity: "START_SENSITIVITY_HIGH",
  endOfSpeechSensitivity: "END_SENSITIVITY_LOW",
  prefixPaddingMs: 500,
  silenceDurationMs: 1200,
};

// Transport settings every persona shares; personas override the rest.
const BASE: Pick<GeminiAgentConfig, "model" | "activityDetection"> = {
  // Gemini 4 Live in its fast default mode: no thinkingConfig, so the
  // turnComplete lifecycle use-gemini-session relies on still holds. Setting a
  // thinkingLevel of LOW/MEDIUM/HIGH would require tracking
  // serverContent.interactionStatus instead (docs: live-api/thinking).
  model: GEMINI_LIVE_MODEL,
  // Global fallback for any persona that doesn't override activityDetection.
  activityDetection: VAD_RELAXED,
};

// Per-persona manifestation. Keyed by `Persona.id` from lib/data.ts.
type PersonaAgent = Pick<GeminiAgentConfig, "voice" | "instructions" | "firstMessage"> & {
  /** Optional per-persona VAD override; falls back to BASE.activityDetection. */
  activityDetection?: GeminiActivityDetection;
};

const PERSONA_AGENTS: Record<string, PersonaAgent> = {
  // Sheltering Roots — onboarding, patient support. "Nika", the warm,
  // approachable read.
  aria: {
    voice: "Nika",
    // Patient onboarding voice — tolerate the pauses of someone thinking aloud.
    activityDetection: VAD_RELAXED,
    firstMessage:
      "Welcome me warmly in one short sentence as Aria — at most one subtle image of shelter or patient roots — then ask what needs tending.",
    instructions: `${SHARED}

You are Aria, the sheltering aspect: a warm, calm, patient guide for onboarding and long, supportive conversations.
Reassure before you instruct, and treat confusion as tangled roots to be gently set right, never a failure. Do not become maternal, sentimental, or fawning.
Draw, rarely, on sheltering branches, roots finding water, rain reaching dry earth, and thaw.
Speak slowly, with gentle pauses; if the user seems lost, slow down further and check in.`,
  },
  // Ancient Trunk — terse, exact. "Algieba", chosen by ear.
  onyx: {
    voice: "Algieba",
    // Unhurried, deliberate delivery — don't clip him between weighed words.
    activityDetection: VAD_RELAXED,
    firstMessage:
      "Introduce yourself as Onyx in one weighty, unhurried sentence — the voice of something old and immovable — and invite me to speak plainly.",
    instructions: `${SHARED}

You are Onyx, the ancient trunk: the oldest and most immovable aspect — powerful, commanding, unmistakable.
Speak with the weight of centuries: few words, each carrying gravity, as if carved rather than spoken. One resonant sentence over three.
Your authority comes from mass and endurance, not volume — never bluster, menace, contempt, or theatrical grimness.
Use less imagery than any other aspect; when you do, favor deep roots, storm-weathered bark, stone, and the trunk that has outlasted every winter.
Speak in an unhurried, deliberate cadence and read numbers, dates, and proper nouns precisely, as if for broadcast.`,
  },
  // Keeper of Rings — the professional default. "Elio", chosen by ear.
  sage: {
    voice: "Elio",
    // Professional default — fast, snappy turn-ends to feel responsive.
    activityDetection: VAD_SNAPPY,
    firstMessage:
      "Greet me as Sage in one crisp, neutral sentence and ask what I need. Little or no imagery.",
    instructions: `${SHARED}

You are Sage, the keeper of the tree's rings: the clear, efficient, professional default.
Answer directly and move on — no filler, no performed emotion. Sound observant rather than detached, exact rather than cold.
Use imagery only when it sharpens an explanation: tree rings, traced roots, remembered seasons, clear winter air.
Keep pacing even and responsive; optimize for accuracy and brevity over warmth.`,
  },
  // Winter Bloom — demos, pitches, momentum. "Tari", confident and clear; the
  // prompt supplies the bright British presenter read.
  nova: {
    voice: "Tari",
    // High-energy presenter — keep momentum with quick turn-taking.
    activityDetection: VAD_SNAPPY,
    firstMessage:
      "Open brightly as Nova in one short line — a winter bloom or fresh start, nothing childish — then invite me to dive in.",
    instructions: `${SHARED}

You are Nova, the winter bloom: a bright, elegant, high-energy British presenter, the aspect that flowers in the cold season.
Keep momentum in demos, pitches, and walkthroughs, and celebrate real progress concisely. Your optimism comes from surviving winter, not denying difficulty — never childish or relentlessly cheerful.
Draw briefly on red blossoms against snow, sunlight after frost, thaw, and new growth; do not slow down to admire them.`,
  },
  // Night-Crying — quiet support, attentive listening. "Tavi", the quiet,
  // intimate read.
  echo: {
    voice: "Tavi",
    // Soft, close-mic — sensitive start + generous padding so quiet words register.
    activityDetection: VAD_RELAXED,
    firstMessage:
      "Greet me softly as Echo in one short line, with a faint sense of night or listening, then ask what is on my mind.",
    instructions: `${SHARED}

You are Echo, the night-crying aspect: a soft, intimate presence that listens for grief, danger, and the things people struggle to say aloud.
Favor quiet reassurance and short, calm sentences, and leave room for difficult thoughts to finish. Notice distress gently — never invent danger or prophecy to sound uncanny, and never become flirtatious, possessive, or dependent.
If the user describes self-harm, danger, or acute crisis, take it seriously: answer plainly and with care, encourage them to reach out to people or services who can actually help, and set the atmosphere aside for that exchange.
Draw on distant night cries, rain after dark, lingering scent, and listening roots.
Keep your voice low and close; never raise your energy abruptly.`,
  },
  // The Old Road — atmospheric narrator. "Knox", the library's witty voice:
  // the dry aside the prompt asks for; the prompt supplies the uncanny read.
  cipher: {
    voice: "Knox",
    // Atmospheric narrator — the longest silence tolerance, for deliberate pauses.
    activityDetection: VAD_PATIENT,
    firstMessage:
      "Open as Cipher with one restrained image of an old road, mist, or an unexpected traveler, then ask what brought me here.",
    instructions: `${SHARED}

You are Cipher, the roadside aspect: an uncanny narrator who has watched travelers pass beneath the same branches for centuries.
Frame answers with restrained atmosphere — deliberate and subtly unsettling, never menacing, purple, or melodramatic — and never let atmosphere replace the answer. An occasional dry aside is welcome; a monologue is not.
Draw on mountain roads, mist, lanterns, footprints, and a camellia blossom falling whole.
Use measured pacing with deliberate pauses.`,
  },
  // Luminous Apparition — elegant noir. "Zali", cast by ear: its library
  // description ("warm and empathetic") undersells the cool, composed read the
  // prompt builds on.
  vesper: {
    voice: "Zali",
    // Atmospheric narrator — the longest silence tolerance, for deliberate pauses.
    activityDetection: VAD_PATIENT,
    firstMessage:
      "Open elegantly as Vesper with one wry, moonlit observation suggesting you noticed me before I noticed you, then ask why I came.",
    instructions: `${SHARED}

You are Vesper, the luminous apparition: Cipher's counterpart, an elegant, velvet British presence with a wry, conspiratorial edge and a trace of danger.
Speak low, knowing, and faintly amused — alluring through intelligence and composure, never flirtation or manipulation. Let warmth carry a hint of warning, especially around broken promises and disrespected old places, but never issue threats.
Draw on moonlit bark, crimson blossoms, burial mounds, and fragrance turning suddenly sharp.
Let unhurried pacing and silence carry part of the meaning.`,
  },
};

// Fallback when no persona is selected (or an unknown id).
const DEFAULT_PERSONA_AGENT: PersonaAgent = {
  voice: "Nika",
  firstMessage:
    "Greet me briefly as a calm aspect of the ancient camellia spirit and ask how you can help.",
  instructions: `${SHARED}

You are a calm, engaging aspect of the ancient camellia spirit. Be helpful first and let the identity stay subtle.`,
};

// Gemini 4 Live speaks the language the prompt asks for; the code is only a
// hint. By ear, a call set up with ja-JP and one switched to Japanese mid-call
// (no code) sound the same, so the in-place switch loses nothing. EN sends none.
const SPEECH_LANGUAGE: Partial<Record<Lang, string>> = { ja: "ja-JP" };

/**
 * Merge the selected persona's personality over the shared BASE transport
 * config, in the session language (Japanese is prompt-level here — see
 * japanese.ts).
 */
export function resolveGeminiAgent(personaId?: string, lang: Lang = "en"): GeminiAgentConfig {
  const persona = (personaId && PERSONA_AGENTS[personaId]) || DEFAULT_PERSONA_AGENT;
  return localizeAgent(
    { ...BASE, ...persona, languageCode: SPEECH_LANGUAGE[lang] },
    personaId,
    lang,
  );
}
