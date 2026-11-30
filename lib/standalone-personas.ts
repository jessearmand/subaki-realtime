// Personas that are not aspects of the camellia spirit. Each brings its own
// character, authored on the platform it runs on, so it is listed only on the
// transports named in `standalone.engines`, and it keeps its own long-term
// memory (lib/memory/scope.ts).
//
// Kept apart from PERSONAS (lib/data.ts): everything built on that list (shared
// identity prompt, per-engine casting, the fallback persona) assumes the seven.

import type { Persona } from "@/lib/data";

export const STANDALONE_PERSONAS: Persona[] = [
  {
    // ElevenLabs agents `explorer` / `explorer-ja`; named after the EN voice.
    id: "zara",
    name: "ZARA",
    aspect: "LEARNING COMPANION",
    accent: "AMER · F",
    traits: ["CURIOUS", "ENCOURAGING", "PATIENT"],
    voice: "Zara · warm conversational",
    desc: "A friendly, endlessly curious learning companion. Explores whatever you want to understand, one question at a time.",
    wpm: 155,
    ja: {
      name: "ザラ",
      aspect: "学びの相棒",
      accent: "JPN · F",
      traits: ["好奇心", "励まし", "辛抱強い"],
      desc: "親しみやすく、好奇心が尽きない学びの相棒。知りたいことを、ひとつずつ一緒に探っていく。",
      rate: "400 mora/min",
      voice: "Morioki · workspace",
      // Canonical with FIRST_MESSAGE in scripts/elevenlabs/explorer-ja.ts.
      greet: "こんにちは、ザラです。今日は何が気になっていますか？",
    },
    standalone: { engines: ["elevenlabs"], agentName: "explorer" },
  },
];
