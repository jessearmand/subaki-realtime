// Japanese for the prompt-level engines (xAI Grok Voice, OpenAI Realtime,
// Gemini Live native audio).
//
// None of these sessions has a language parameter — the model follows the
// instructions and the opening turn. The UI's language toggle decides the reply
// language, not the language the user happens to speak, so every session gets a
// language rule:
//   - English: a rule to reply in English, appended to the persona prompt.
//     Without it the model follows the user into another language, and a call
//     switched mid-call from Japanese (Gemini's in-place contextUpdate) keeps
//     answering in Japanese from its history.
//   - Japanese: the Japanese rule, plus the opening direction swapped for one
//     that elicits the persona's Japanese greeting.
// (OpenAI and xAI additionally take a hint for transcribing the user — see
// openai-agent.ts and xai-agent.ts.)
//
// ElevenLabs does NOT go through here: it routes Japanese to a dedicated JA
// agent with its own JA prompt and cast voice (elevenlabs-agent.ts).

import { PERSONAS } from "@/lib/data";
import type { Lang } from "@/lib/lang";

/** The slice of an engine's agent config that carries language. */
interface Localizable {
  instructions: string;
  firstMessage: string;
}

const ENGLISH_RULE =
  "Language: always converse in natural spoken English. Keep replying in English if the " +
  "user speaks another language, or if earlier turns of this conversation were in another " +
  "language, unless they explicitly ask you to switch.";

function japaneseRule(jaName?: string): string {
  const name = jaName ? ` Say your own name in its Japanese form, ${jaName}.` : "";
  return (
    "Language: always converse in natural spoken Japanese (日本語), even though these " +
    "instructions are written in English. Keep replying in Japanese if the user speaks " +
    "another language, or if earlier turns of this conversation were in another language, " +
    "unless they explicitly ask you to switch. Match the user's level of " +
    "politeness." +
    name
  );
}

// The engines elicit their opening from a user-side direction (never a
// scripted assistant turn), so the greeting is requested, not injected.
function greetingDirection(greet?: string): string {
  return greet
    ? `Open in Japanese. Say this greeting word for word, then wait for my reply: 「${greet}」`
    : "Greet me briefly in Japanese as a calm aspect of the ancient camellia spirit and ask how you can help.";
}

const LANGUAGE_NAME: Record<Lang, string> = { en: "English", ja: "Japanese (日本語)" };

/**
 * Appended to the instructions when a live call changes language in place
 * (Gemini's contextUpdate). The language rule alone isn't enough there: after a
 * few turns in the old language, the history outweighs it and the model keeps
 * answering in the old language. Naming the switch fixes that.
 */
export function languageSwitchNote(lang: Lang): string {
  const name = LANGUAGE_NAME[lang];
  return (
    `The user has just switched this conversation to ${name}. Earlier turns may be in ` +
    `another language; from your next reply on, speak only ${name}, whatever language the ` +
    "user uses."
  );
}

/**
 * Apply the session language to a resolved agent config. English appends the
 * English rule; Japanese appends the Japanese rule and swaps the opening
 * direction.
 */
export function localizeAgent<T extends Localizable>(
  agent: T,
  personaId: string | undefined,
  lang: Lang,
): T {
  if (lang !== "ja") return { ...agent, instructions: `${agent.instructions}\n\n${ENGLISH_RULE}` };
  const ja = PERSONAS.find((p) => p.id === personaId)?.ja;
  return {
    ...agent,
    instructions: `${agent.instructions}\n\n${japaneseRule(ja?.name)}`,
    firstMessage: greetingDirection(ja?.greet),
  };
}
