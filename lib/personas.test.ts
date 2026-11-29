import { describe, expect, test } from "bun:test";
import { PERSONAS, PROVIDERS } from "@/lib/data";
import { formatMemoryUpdate } from "@/lib/memory/framing";
import { memoryScope } from "@/lib/memory/scope";
import { agentPersona, resolveElevenLabsAgentId } from "@/lib/realtime/elevenlabs-agent";
import { findPersona, jaAgentName, personasFor } from "./personas";

const USER = "tsubaki-00000000-0000-4000-8000-000000000000";

describe("standalone personas", () => {
  test("are offered on ElevenLabs only", () => {
    for (const provider of PROVIDERS) {
      const ids = personasFor(provider).map((p) => p.id);
      expect(ids.includes("zara")).toBe(provider.engine === "elevenlabs");
      expect(ids.slice(0, PERSONAS.length)).toEqual(PERSONAS.map((p) => p.id));
    }
  });

  test("have an agent per language that maps back to them", () => {
    for (const lang of ["en", "ja"] as const) {
      const agentId = resolveElevenLabsAgentId("zara", lang);
      expect(agentPersona(agentId ?? "")).toEqual({ personaId: "zara", lang });
    }
    expect(resolveElevenLabsAgentId("zara", "en")).not.toBe(resolveElevenLabsAgentId("zara", "ja"));
    expect(findPersona("zara")?.ja.name).toBe("ザラ");
    expect(jaAgentName("zara")).toBe("explorer-ja");
    expect(jaAgentName("aria")).toBe("tsubaki-aria-ja");
  });

  test("keep their own memory, while the aspects share one", () => {
    for (const p of PERSONAS) expect(memoryScope(USER, p.id)).toBe(USER);
    expect(memoryScope(USER, undefined)).toBe(USER);
    expect(memoryScope(USER, "zara")).not.toBe(USER);
  });

  test("are not told they have other aspects", () => {
    expect(formatMemoryUpdate(["likes tea"], "en", "zara")).not.toContain("aspects");
    expect(formatMemoryUpdate(["likes tea"], "ja", "zara")).not.toContain("別の相");
    expect(formatMemoryUpdate(["likes tea"], "en", "aria")).toContain("aspects");
  });
});
