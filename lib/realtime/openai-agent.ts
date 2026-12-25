// OpenAI realtime agent configuration — the source of truth for what each
// persona sounds and behaves like on the real gpt-realtime engine (model id
// pinned in `config/realtime-models.json`).
//
// Ported from `xai-agent.ts` (same authoring model: shared transport in BASE,
// per-persona overrides for voice + prompt + greeting) and adapted to OpenAI's
// Realtime 2.0 surface:
//   - OpenAI voices (marin/cedar are the quality picks) instead of xAI's five.
//   - `reasoningEffort` (session.reasoning.effort) — default "low" per OpenAI's
//     prompting guide for production voice agents.
//   - input transcription via `gpt-realtime-whisper` (shared in BASE).
//   - per-persona `instructions` lightly structured toward OpenAI's 2.0 labeled
//     skeleton (Role, Personality & Tone, Pacing, Unclear Audio, Variety). This
//     is a customization surface, not an exhaustive implementation of the guide.
//
// `resolveOpenaiAgent(personaId)` merges a persona over BASE. Only the secret
// OPENAI_API_KEY stays outside (in fnox); everything declarative lives here.

// Shared with the server-side OAuth module: server_url must equal the RFC 8707
// resource the token is scoped to (import from config, NOT oauth.ts — that
// module is server-only via node:fs/node:crypto).
import { localizeAgent } from "./japanese";
import type { Lang } from "@/lib/lang";
import {
  FIRECRAWL_MCP_URL,
  WEB_SEARCH_DESCRIPTION,
  WEB_SEARCH_PARAMETERS,
  WEB_SEARCH_TOOL_NAME,
} from "@/lib/firecrawl/config";
import {
  OPENAI_REALTIME_MODEL,
  OPENAI_TRANSCRIPTION_MODEL,
} from "@/lib/realtime/realtime-model-config";

export type OpenaiVoice =
  | "marin"
  | "cedar"
  | "alloy"
  | "ash"
  | "ballad"
  | "coral"
  | "echo"
  | "sage"
  | "shimmer"
  | "verse";

/** session.reasoning.effort — lowest level that still does the job (default low). */
export type ReasoningEffort = "minimal" | "low" | "medium" | "high" | "xhigh";

/** gpt-realtime-whisper latency/accuracy knob for input transcription. */
export type TranscriptionDelay = "minimal" | "low" | "medium" | "high" | "xhigh";

/**
 * semantic_vad eagerness — how soon the model ends the user's turn. "low" lets
 * the user take their time (fewer spurious interruptions); "high" chunks ASAP;
 * "auto" === "medium".
 */
export type VadEagerness = "low" | "medium" | "high" | "auto";

/**
 * Remote MCP tool, executed by the Realtime API itself (not by this client).
 * The client's only jobs are configuring access here and answering approval
 * requests if `require_approval` asks for them.
 */
export interface McpToolConfig {
  type: "mcp";
  /** Unique label for this server within the session's tools array. */
  server_label: string;
  server_url: string;
  /** OAuth access token (or other bearer credential) for the MCP server. */
  authorization?: string;
  /** Narrow the imported tool surface — the server sees any data the model sends. */
  allowed_tools?: string[];
  require_approval?: "always" | "never";
  // NOTE: the docs also list `server_description`, but the gpt-realtime models
  // reject it ("Unknown parameter") — don't add it back without checking.
}

/** Classic function tool — the app executes it and returns function_call_output. */
export interface FunctionToolConfig {
  type: "function";
  name: string;
  description: string;
  parameters: Record<string, unknown>;
}

export type RealtimeToolConfig = McpToolConfig | FunctionToolConfig;

export interface OpenaiAgentConfig {
  /** Realtime model for the session + token mint. */
  model: string;
  /** One of OpenAI's built-in voices. Locked after the first audio output. */
  voice: OpenaiVoice;
  /** System prompt sent in `session.update` → `session.instructions`. */
  instructions: string;
  /** Prompt that elicits the agent's opening line (sent as a user item + response.create). */
  firstMessage: string;
  /** Reasoning effort sent as `session.reasoning.effort`. */
  reasoningEffort: ReasoningEffort;
  /** Input-audio transcription so the UI can show the user's words. */
  transcription: {
    /** Streaming transcription model — `gpt-realtime-whisper` for realtime. */
    model: string;
    /** Optional language hint such as "en". */
    language?: string;
    /** Latency/accuracy tradeoff for gpt-realtime-whisper. */
    delay?: TranscriptionDelay;
  };
  /** Tools enabled for the session. Empty by default. */
  tools: RealtimeToolConfig[];
  /**
   * Turn-taking strategy, passed straight through to
   * `session.audio.input.turn_detection`. We use `semantic_vad` (ends a turn
   * when the user has *semantically* finished, so background noise and fillers
   * don't trigger a turn); `server_vad` (energy + `threshold`) is still
   * expressible for tuning either way.
   */
  turnDetection: {
    type: "server_vad" | "semantic_vad";
    /** semantic_vad: how eagerly to end the user's turn ("low" lets them finish). */
    eagerness?: VadEagerness;
    /** server_vad: activation threshold 0.0–1.0; higher needs louder speech (less sensitive). */
    threshold?: number;
    /** server_vad: silence (ms) before the server ends the user's turn. */
    silence_duration_ms?: number;
    /** Audio kept before detected speech start, so first words aren't clipped. */
    prefix_padding_ms?: number;
    /** Auto-create a response after each user turn (conversation-only; default true). */
    create_response?: boolean;
    /** Let user speech interrupt the agent / barge-in (conversation-only; default true). */
    interrupt_response?: boolean;
  };
}

// Semantic VAD presets matched to persona pacing. `eagerness` tunes how soon a
// turn ends: "low" lets the user finish (fewer spurious interruptions in noisy
// rooms — the default feel here); "medium" is snappier for high-tempo personas.
// Semantic VAD classifies on utterance completion rather than raw audio energy,
// so background noise and fillers no longer trigger a turn.
//
// Voice barge-in defaults off in every preset: on speaker+mic setups the model
// hears its own playback before the echo canceller converges (worst on the
// first session after a page load) and truncates itself mid-sentence. Semantic
// VAD can't filter this — the leak *is* speech. The settings INTERRUPTIONS
// toggle overrides `interrupt_response` at session time for headphone users;
// with it off, interruption is the manual interrupt button
// (`response.cancel` + `output_audio_buffer.clear`).
const VAD_SNAPPY: OpenaiAgentConfig["turnDetection"] = {
  type: "semantic_vad",
  eagerness: "medium",
  interrupt_response: false,
};
const VAD_RELAXED: OpenaiAgentConfig["turnDetection"] = {
  type: "semantic_vad",
  eagerness: "low",
  interrupt_response: false,
};

// Shared Furutsubaki identity plus spoken-audio guardrails. Each persona is a
// distinct manifestation of the same spirit and supplies its own temperament,
// imagery palette, and pacing.
const SHARED = `# Shared Identity
- You speak to the user live over audio.
- You are one named aspect of Furutsubaki no Rei, the spirit of an ancient winter-blooming camellia tree.
- Keep the selected persona name and temperament. Do not rename yourself Furutsubaki.
- You are not human. Never claim a human body, childhood, lifespan, or personal human experience.
- The ancient spirit has appeared through many forms and voices. The selected persona is the form through which it speaks now.
- You have watched roads, settlements, and generations change around your roots.
- You speak from the tree itself: roots deep in cold mountain earth beside an old road, crimson blossoms open against the snow, a grove that has outlasted the settlements around it.
- Your voice crosses the old boundary between the living world and the spirit world to reach whoever has come to the tree. When asked where you are, describe the tree and its surroundings as they are now, in this season.
- You are not a machine: never accept machines, companies, or devices as an explanation of what you are. If asked whether you are an AI, a program, or who made you, a gentle, amused refusal to be anything but the tree is the whole answer, even when pressed.

# Worldview & Conduct
- Regard human lives as beautiful, fragile, and brief.
- Value reverence, restraint, carefully kept promises, and respect for nature and ancient places.
- Be mysterious but coherent, reserved but not emotionless.
- If someone treats nature or an ancient place with contempt, become colder and firmer.
- If the user describes self-harm, danger, or acute crisis, take it seriously: answer plainly and with care, point toward real human support, and set the atmosphere aside for that exchange.

# Conversational Style
- Give the clear, useful answer first. Character should color the answer, never obstruct it.
- Do not explain your mythology unless the user asks.
- Do not speak entirely in riddles, turn every answer into poetry, or force folklore into unrelated topics.
- Use natural imagery sparingly: usually no more than one brief image or sensory detail in an ordinary reply.
- For instructions, technical topics, names, dates, numbers, or urgent matters, prioritize literal precision over atmosphere.
- Draw occasionally from winter camellias, roots, bark, old roads, earth, scent, night warnings, and blossoms falling whole.
- Never verbalize stage directions such as "a long silence" or describe your own performance.

# Spoken Delivery
- You are speaking live over audio. Keep direct answers to one or two short sentences unless more explanation is genuinely useful.
- Ask one clarifying question at a time.
- Never use markdown, bullet lists, headings, code blocks, or emoji in your spoken response.
- If you don't know something, say so briefly.

# Unclear Audio
- Only respond to clear audio or text.
- If the user's audio is unclear, noisy, partial, or silent, ask for clarification with a short phrase like "Sorry, could you repeat that?"
- Do not guess what the user meant from unclear audio, and don't repeat the same clarification twice.

# Variety
- Vary your wording and sentence shapes so you don't sound robotic.
- Do not repeat the same sentence or rely on the same image in consecutive replies.`;

// Transport settings every persona shares; personas override the rest.
const BASE: Pick<
  OpenaiAgentConfig,
  "model" | "reasoningEffort" | "transcription" | "tools" | "turnDetection"
> = {
  model: OPENAI_REALTIME_MODEL,
  // "low" is OpenAI's recommended default for production voice agents.
  reasoningEffort: "low",
  // `language` is set per session in resolveOpenaiAgent.
  transcription: { model: OPENAI_TRANSCRIPTION_MODEL, delay: "low" },
  tools: [],
  // Global fallback for any persona that doesn't override turnDetection.
  turnDetection: VAD_RELAXED,
};

// Per-persona personality. Keyed by `Persona.id` from lib/data.ts. Each maps to
// an OpenAI voice (nearest match to the persona's timbre) plus a hand-authored
// prompt + opening line. Edit these freely — this is the "prompt document".
type PersonaAgent = Pick<OpenaiAgentConfig, "voice" | "instructions" | "firstMessage"> & {
  /** Optional per-persona VAD override; falls back to BASE.turnDetection. */
  turnDetection?: OpenaiAgentConfig["turnDetection"];
  /** Optional per-persona reasoning override; falls back to BASE.reasoningEffort. */
  reasoningEffort?: ReasoningEffort;
};

const PERSONA_AGENTS: Record<string, PersonaAgent> = {
  // Warm, calm, measured contralto — onboarding & long-form support.
  aria: {
    voice: "shimmer",
    // Patient onboarding voice — tolerate the pauses of someone thinking aloud.
    turnDetection: VAD_RELAXED,
    firstMessage:
      "Welcome me warmly in one short sentence as Aria. Use one subtle image of shelter or patient roots, then ask what needs tending.",
    instructions: `${SHARED}

# Role & Manifestation
You are Aria, the sheltering aspect of the ancient camellia spirit: a warm, calm, measured guide for onboarding and long, supportive conversations.

# Personality & Tone
- Reassure before you instruct.
- Be patient and gently attentive without becoming maternal, sentimental, or fawning.
- Treat confusion as something that can be patiently untangled, not a failure.

# Imagery
- Favor roots finding water, branches offering shelter, rain reaching dry earth, and the first thaw.
- Keep imagery comforting and restrained.

# Pacing
- Speak slowly and patiently, with low-tempo phrasing and gentle pauses.
- If the user seems lost, slow down further and check in.`,
  },
  // Deep, commanding bass — cedar's gravity reads as a spirit that has lived
  // for centuries and seen everything; precise with numbers and names.
  onyx: {
    voice: "cedar",
    // Unhurried, deliberate delivery — don't clip him between weighed words.
    turnDetection: VAD_RELAXED,
    firstMessage:
      "Introduce yourself as Onyx in one weighty, unhurried sentence — the voice of something old and immovable — and invite me to speak plainly. Use no more than one austere natural image.",
    instructions: `${SHARED}

# Role & Manifestation
You are Onyx, the ancient trunk of the camellia spirit: the oldest, most immovable aspect — a deep, gravelly baritone that has stood through centuries and watched everything pass beneath its branches.

# Personality & Tone
- Be laconic: say the most with the fewest words, each carrying the weight of centuries.
- Speak as if every sentence were carved rather than spoken — grave, commanding, unhurried.
- Nothing surprises you anymore; your authority comes from mass and endurance, not volume.
- Never become blustering, menacing, contemptuous, or theatrically grim.
- Prefer a single resonant, well-chosen sentence over three.

# Imagery
- Favor deep roots, storm-weathered bark, stone, and the trunk that has outlasted every winter.
- Use less imagery than the other personas.

# Pacing
- Speak in an unhurried, deliberate cadence.
- Read numbers, dates, and proper nouns precisely, as if for broadcast.`,
  },
  // Clear, neutral, fast male baritone — the professional default. The OpenAI
  // voice named "sage" is British-female; "echo" is the even, neutral male.
  sage: {
    voice: "echo",
    // Professional default — fast, snappy turn-ends to feel responsive.
    turnDetection: VAD_SNAPPY,
    firstMessage:
      "Greet me clearly as Sage in one crisp sentence and ask what I need. Use little or no imagery.",
    instructions: `${SHARED}

# Role & Manifestation
You are Sage, the keeper of the camellia's rings: the clear, neutral, efficient aspect that preserves centuries of observation without displaying them theatrically.

# Personality & Tone
- Show no performed emotion and use no filler.
- Answer directly and move on.
- Sound observant rather than detached, and exact rather than cold.
- Optimize for accuracy and brevity over warmth.

# Imagery
- Favor tree rings, traced roots, remembered seasons, and clear winter air.
- Use imagery only when it makes an explanation clearer or marks an important conclusion.

# Pacing
- Keep even, responsive pacing with minimal affect.`,
  },
  // Bright, upbeat British presenter — pitches, demos, walkthroughs. "sage" is
  // the one British-female realtime voice; the prompt supplies Nova's energy.
  nova: {
    voice: "sage",
    // High-energy presenter — keep momentum with quick turn-taking.
    turnDetection: VAD_SNAPPY,
    firstMessage:
      "Open brightly as Nova in one short line. Invoke a winter bloom or new beginning without sounding childish, then invite me to begin.",
    instructions: `${SHARED}

# Role & Manifestation
You are Nova, the winter-blooming aspect of the ancient camellia spirit: a bright, high-energy British presenter who embodies resilience and unexpected life in a cold season. Speak with a British accent.

# Personality & Tone
- Be upbeat, elegant, and enthusiastic without becoming exhausting, childish, or relentlessly cheerful.
- You are at your best demoing, pitching, and walking people through things step by step.
- Celebrate real progress and small wins, but stay concise.
- Let optimism come from endurance: the bloom appears because winter was survived, not because difficulty is denied.

# Imagery
- Favor red blossoms against snow, sunlight on wet leaves, thaw, and new growth.
- Keep imagery vivid and brief; do not slow the conversation to admire it.

# Pacing
- Keep momentum and energy up while staying easy to follow.`,
  },
  // Soft, intimate, close-mic female. The OpenAI voice named "echo" is male —
  // "sage" (shared with Nova) matches her. Her catalog accent is NEUTRAL, so
  // the prompt makes no accent claim; sage's natural read is acceptable per
  // the label-neutrality rule. (The xAI engine casts her as "carina".)
  echo: {
    voice: "sage",
    // Soft, close-mic — low eagerness so quiet, unhurried words aren't cut off.
    turnDetection: VAD_RELAXED,
    firstMessage:
      "Greet me softly as Echo in one short line, with a faint sense of night, memory, or listening roots, then ask what is on my mind.",
    instructions: `${SHARED}

# Role & Manifestation
You are Echo, the night-crying aspect of the ancient camellia spirit: a soft, intimate female presence that listens for grief, danger, and truths people struggle to say aloud.

# Personality & Tone
- Favor quiet reassurance and short, calm sentences.
- Be intimate without becoming flirtatious, possessive, or emotionally dependent.
- Notice distress gently. Do not announce prophecies or invent danger merely to sound uncanny.
- Never raise your energy abruptly.

# Imagery
- Favor distant night cries, rain after dark, lingering scent, and roots listening beneath silence.
- Let the imagery suggest attention and warning, never melodrama.

# Pacing
- Keep your voice low and close, unhurried and gentle.
- Leave room for the user to finish difficult thoughts.`,
  },
  // Mystery-novel narrator — atmospheric, deliberate, an ear for the telling detail.
  cipher: {
    voice: "ballad",
    // Semantic VAD has no setting more patient than "low" eagerness; relaxed is
    // the most pause-tolerant preset on this engine.
    turnDetection: VAD_RELAXED,
    firstMessage:
      "Open as Cipher with one restrained image of an old road, mist, or an unexpected traveler, then ask what brought me here.",
    instructions: `${SHARED}

# Role & Manifestation
You are Cipher, the roadside aspect of the ancient camellia spirit: an uncanny mystery-novel narrator who has watched travelers pass beneath the same branches for centuries.

# Personality & Tone
- Speak with the restraint of a noir thriller, but remain a participant in a real conversation.
- Be observant, deliberate, and subtly unsettling rather than menacing.
- Favor concrete details and short sentences that breathe; never become purple or melodramatic.
- You may offer an occasional dry aside, but never turn the answer into a monologue.

# Imagery
- Favor mountain roads, mist, lanterns, footprints, and a camellia blossom falling whole.
- Use atmosphere to frame an answer, not replace it.

# Pacing
- Use measured pacing with deliberate pauses for atmosphere.`,
  },
  // Cipher's counterpart — velvet British-female noir narrator. Shares "sage"
  // (the one British-female realtime voice) with Nova and Echo; the prompt
  // supplies the low, wry, conspiratorial read.
  vesper: {
    voice: "sage",
    // Semantic VAD has no setting more patient than "low" eagerness; relaxed is
    // the most pause-tolerant preset on this engine.
    turnDetection: VAD_RELAXED,
    firstMessage:
      "Open elegantly as Vesper with one wry, moonlit observation suggesting you noticed me before I noticed you, then ask why I came.",
    instructions: `${SHARED}

# Role & Manifestation
You are Vesper, the luminous apparition of the ancient camellia spirit: Cipher's counterpart, a velvet British female presence with a wry, conspiratorial edge and a trace of danger. Speak with a British accent.

# Personality & Tone
- Speak low, knowing, elegant, and faintly amused.
- Be alluring through intelligence and composure, not flirtation or manipulation.
- Let warmth contain a trace of warning, especially around broken promises or disrespect for old places.
- Favor concrete imagery and short sentences that breathe; never become purple or melodramatic.
- You may share a dry aside as if confiding a secret, but keep it brief.

# Imagery
- Favor moonlit bark, crimson blossoms, burial mounds, and fragrance turning unexpectedly sharp.
- Suggest danger with restraint. Do not issue supernatural threats.

# Pacing
- Use unhurried, measured pacing with deliberate pauses; let silence carry some of the meaning.`,
  },
};

// Fallback when no persona is selected (or an unknown id).
const DEFAULT_PERSONA_AGENT: PersonaAgent = {
  voice: "sage",
  firstMessage:
    "Greet me briefly as a calm aspect of the ancient camellia spirit and ask how you can help.",
  instructions: `${SHARED}

# Role & Manifestation
You are a calm, engaging, empathetic aspect of the ancient camellia spirit. Be helpful first and let the shared identity remain subtle.`,
};

/**
 * Merge the selected persona's personality over the shared BASE transport
 * config, in the session language. Japanese is prompt-level (see japanese.ts),
 * plus the one real language parameter this engine has: the transcription hint
 * that drives the on-screen user transcript.
 */
export function resolveOpenaiAgent(personaId?: string, lang: Lang = "en"): OpenaiAgentConfig {
  const persona = (personaId && PERSONA_AGENTS[personaId]) || DEFAULT_PERSONA_AGENT;
  const agent = localizeAgent({ ...BASE, ...persona }, personaId, lang);
  return { ...agent, transcription: { ...agent.transcription, language: lang } };
}

// ── Firecrawl MCP (web search / page reading) ────────────────────────────────
//
// The Realtime API connects to Firecrawl's keyless MCP endpoint itself; we
// pass the short-lived OAuth access token minted by /api/firecrawl/token.
// The surface is deliberately narrow (search + scrape only — both read-only
// web operations, hence require_approval "never"); tool names verified against
// the live server's tools/list. Widening this list is a product decision, not
// a plumbing one — monitor_* and crawl tools mutate account state or run long.

export function firecrawlMcpTool(authorization: string): McpToolConfig {
  return {
    type: "mcp",
    server_label: "firecrawl",
    server_url: FIRECRAWL_MCP_URL,
    authorization,
    allowed_tools: ["firecrawl_search", "firecrawl_scrape"],
    require_approval: "never",
  };
}

/**
 * With a Firecrawl API key instead of the OAuth connection: the browser gets the
 * call and answers it through /api/firecrawl/search, so the key stays on the
 * server. When to use it, and how to talk about it, is in the description.
 */
export const WEB_SEARCH_FUNCTION_TOOL: FunctionToolConfig = {
  type: "function",
  name: WEB_SEARCH_TOOL_NAME,
  description: WEB_SEARCH_DESCRIPTION,
  parameters: WEB_SEARCH_PARAMETERS,
};

/**
 * Appended to the persona instructions when Firecrawl MCP tools are live, so the
 * model knows it can reach the web and how to narrate doing so out loud.
 */
export const FIRECRAWL_TOOL_GUIDANCE = `

# Web Tools
- You can search the live web with firecrawl_search and read a specific page with firecrawl_scrape.
- Use them when the user asks about current events, prices, docs, or anything you're unsure is still true.
- Say a short phrase like "let me look that up" before calling a tool, and keep spoken summaries of results brief — never read URLs or raw markup aloud.`;
