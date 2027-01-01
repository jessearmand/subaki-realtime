import { describe, expect, test } from "bun:test";
import { PERSONAS } from "@/lib/data";
import { gatewaySessionConfig, resolveGatewayAgent } from "./gateway-agent";
import {
  gatewayErrorMessage,
  gatewayProtocols,
  gatewayRealtimeUrl,
  parseGatewayEvent,
  splitContext,
  transcriptionStart,
} from "./gateway-protocol";

describe("persona agents", () => {
  test("every persona has its own voice in each language", () => {
    const voices = (["en", "ja"] as const).flatMap((lang) =>
      PERSONAS.map((p) => resolveGatewayAgent(p.id, lang).voice),
    );
    expect(new Set(voices).size).toBe(PERSONAS.length * 2);
  });

  test("a Japanese session opens with the persona's own greeting", () => {
    for (const { id, ja } of PERSONAS) {
      const { firstMessage, instructions } = resolveGatewayAgent(id, "ja");
      expect(firstMessage).toContain(ja.greet);
      expect(instructions).toContain("natural spoken Japanese");
    }
  });

  test("the end-of-turn pause is one Muse accepts", () => {
    for (const { id } of PERSONAS) {
      expect([200, 400, 600, 800, 1000]).toContain(resolveGatewayAgent(id).silenceDurationMs);
    }
  });
});

describe("session config", () => {
  test("delegates searches only while web search is on", () => {
    const agent = resolveGatewayAgent("aria");
    const on = gatewaySessionConfig(agent, true);
    expect(on.providerOptions?.meta.delegation).toEqual({ type: "client" });
    expect(on.instructions).toContain("delegat");
    expect(on.instructions).toEndWith(agent.instructions);
    const off = gatewaySessionConfig(agent, false);
    expect(off).not.toHaveProperty("providerOptions");
    expect(off.instructions).toBe(agent.instructions);
  });
});

describe("protocol", () => {
  test("the model id is escaped and the token rides a subprotocol", () => {
    expect(gatewayRealtimeUrl("maker/model")).toEndWith("?ai-model-id=maker%2Fmodel");
    expect(gatewayProtocols("transcription", "abc")).toEqual([
      "ai-gateway-transcription.v1",
      "ai-gateway-auth.abc",
    ]);
  });

  test("only a model that takes a language hint gets one", () => {
    const model = { id: "m/x", label: "X", langs: ["en" as const, "ja" as const] };
    expect(transcriptionStart(model, "ja")).not.toHaveProperty("providerOptions");
    expect(transcriptionStart({ ...model, languageHint: true }, "ja")).toMatchObject({
      providerOptions: { deepgram: { streaming: { languageHints: ["ja"] } } },
    });
  });

  test("anything but a typed JSON event is ignored", () => {
    expect(parseGatewayEvent('{"type":"audio-delta","delta":"x"}')?.delta).toBe("x");
    for (const data of ["not json", "null", "{}", '{"type":1}', new ArrayBuffer(2)]) {
      expect(parseGatewayEvent(data)).toBeNull();
    }
  });

  test("long context is cut into parts that fit, at line ends, losing nothing", () => {
    const line = "寒波が来ていて、帰省の足に影響が出そうです。\n";
    const long = line.repeat(100) + "x".repeat(2000);
    const parts = splitContext(long);
    expect(parts.join("")).toBe(long);
    expect(Math.max(...parts.map((p) => p.length))).toBeLessThanOrEqual(800);
    expect(parts[0]).toEndWith("\n");
    expect(splitContext("short")).toEqual(["short"]);
  });

  test("an error is read from either shape", () => {
    expect(gatewayErrorMessage({ type: "error", message: "a" })).toBe("a");
    expect(gatewayErrorMessage({ type: "error", error: { message: "b" } })).toBe("b");
  });
});
