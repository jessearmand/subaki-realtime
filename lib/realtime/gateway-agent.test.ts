import { describe, expect, test } from "bun:test";
import { PERSONAS } from "@/lib/data";
import { WEB_SEARCH_TOOL_NAME } from "@/lib/firecrawl/config";
import { gatewaySessionConfig, resolveGatewayAgent } from "./gateway-agent";
import {
  gatewayProtocols,
  gatewayRealtimeUrl,
  parseGatewayEvent,
  withoutDeliveryTags,
} from "./gateway-protocol";

describe("persona agents", () => {
  test("every persona has its own voice, the same in both languages", () => {
    const voices = PERSONAS.map((p) => resolveGatewayAgent(p.id).voice);
    expect(new Set(voices).size).toBe(PERSONAS.length);
    expect(PERSONAS.map((p) => resolveGatewayAgent(p.id, "ja").voice)).toEqual(voices);
  });

  test("a Japanese session opens with the persona's own greeting", () => {
    for (const { id, ja } of PERSONAS) {
      const { firstMessage, instructions } = resolveGatewayAgent(id, "ja");
      expect(firstMessage).toContain(ja.greet);
      expect(instructions).toContain("natural spoken Japanese");
    }
  });
});

describe("session config", () => {
  test("only a Japanese session hints the transcription language", () => {
    const config = (lang: "en" | "ja") =>
      gatewaySessionConfig(resolveGatewayAgent("aria", lang), true);
    expect(config("ja").inputAudioTranscription).toEqual({ language: "ja" });
    expect(config("en").inputAudioTranscription).toEqual({});
  });

  test("offers the search tool only while it is on", () => {
    const agent = resolveGatewayAgent("aria");
    expect(gatewaySessionConfig(agent, true).tools?.[0].name).toBe(WEB_SEARCH_TOOL_NAME);
    expect(gatewaySessionConfig(agent, true).instructions).toStartWith("TOOLS:");
    expect(gatewaySessionConfig(resolveGatewayAgent("aria", "ja"), true).instructions).toStartWith(
      "ツール:",
    );
    expect(gatewaySessionConfig(agent, false)).not.toHaveProperty("tools");
    expect(gatewaySessionConfig(agent, false).instructions).toBe(agent.instructions);
  });
});

describe("protocol", () => {
  test("the model id is escaped and the token rides a subprotocol", () => {
    expect(gatewayRealtimeUrl("maker/model")).toEndWith("?ai-model-id=maker%2Fmodel");
    expect(gatewayProtocols("abc")).toEqual(["ai-gateway-realtime.v1", "ai-gateway-auth.abc"]);
  });

  test("anything but a typed JSON event is ignored", () => {
    expect(parseGatewayEvent('{"type":"audio-delta","delta":"x"}')?.delta).toBe("x");
    for (const data of ["not json", "null", "{}", '{"type":1}', new ArrayBuffer(2)]) {
      expect(parseGatewayEvent(data)).toBeNull();
    }
  });

  test("delivery tags are dropped, also while one is still arriving", () => {
    expect(withoutDeliveryTags("こんにちは。[calm] 何を話しましょうか。[calm]")).toBe(
      "こんにちは。何を話しましょうか。",
    );
    const reply = "[softly] Hello there. [pause] Sit.";
    const streamed = [...reply].map((_, i) => withoutDeliveryTags(reply.slice(0, i + 1)));
    expect(streamed.at(-1)).toBe("Hello there. Sit.");
    expect(streamed.some((text) => /[[\]]|softly|pause/.test(text))).toBe(false);
  });
});
