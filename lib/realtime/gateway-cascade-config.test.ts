import { describe, expect, test } from "bun:test";
import { PERSONAS } from "@/lib/data";
import { LANGS } from "@/lib/lang";
import {
  GATEWAY_LM_MODELS,
  GATEWAY_STT_MODELS,
  GATEWAY_TTS_MODELS,
  gatewayLegModels,
  gatewayTtsVoice,
  resolveGatewayCascade,
} from "./gateway-cascade-config";
import { LM_MODELS, lmModelsForEngine } from "./lm-config";

describe("catalog", () => {
  test("has no audio model from a maker with a row of its own", () => {
    for (const { id } of [...GATEWAY_STT_MODELS, ...GATEWAY_TTS_MODELS]) {
      expect(id).not.toMatch(/^(google|elevenlabs|xai|spacexai|mistral|openai)\//);
    }
  });

  test("every speech model casts every persona in each of its languages", () => {
    for (const model of GATEWAY_TTS_MODELS) {
      for (const lang of model.langs) {
        const cast = Object.keys(model.voices[lang] ?? {}).sort();
        expect(cast).toEqual(PERSONAS.map((p) => p.id).sort());
      }
    }
  });

  test("the two cascades share out the language models", () => {
    const mistral = lmModelsForEngine("cascade");
    expect(GATEWAY_LM_MODELS.length).toBeGreaterThan(1);
    expect(new Set([...mistral, ...GATEWAY_LM_MODELS]).size).toBe(LM_MODELS.length);
    expect(mistral.length + GATEWAY_LM_MODELS.length).toBe(LM_MODELS.length);
  });
});

describe("resolveGatewayCascade", () => {
  test("the defaults are in the catalog and speak the language", () => {
    for (const lang of LANGS) {
      const { stt, tts } = resolveGatewayCascade({}, lang);
      expect(stt.langs).toContain(lang);
      expect(tts.langs).toContain(lang);
    }
  });

  test("a choice holds wherever it speaks the language, and only there", () => {
    const englishOnly = { stt: "deepgram/flux-general-en", tts: "microsoft/mai-voice-2.1-flash" };
    const en = resolveGatewayCascade(englishOnly, "en");
    expect([en.stt.id, en.tts.id]).toEqual([englishOnly.stt, englishOnly.tts]);
    const ja = resolveGatewayCascade(englishOnly, "ja");
    expect(ja.stt.langs).toContain("ja");
    expect(gatewayLegModels("tts", "ja").map((m) => m.id)).not.toContain(englishOnly.tts);
  });

  test("a language model that can't speak the language gives way to the default", () => {
    const pick = { lm: "gateway-minimax-m3-1-flash" };
    expect(resolveGatewayCascade(pick, "en").lm.id).toBe(pick.lm);
    expect(resolveGatewayCascade(pick, "ja").lm).toEqual(resolveGatewayCascade({}, "ja").lm);
    expect(gatewayLegModels("lm", "ja").map((m) => m.id)).not.toContain(pick.lm);
  });

  test("a choice that has left the catalog gives way to the default", () => {
    const gone = { stt: "x/y", lm: "x", tts: "x/y" };
    expect(resolveGatewayCascade(gone, "en")).toEqual(resolveGatewayCascade({}, "en"));
  });
});

test("an uncast persona still gets a voice", () => {
  const { tts } = resolveGatewayCascade({}, "ja");
  expect(gatewayTtsVoice(tts, "nobody", "ja")).toBeString();
});
