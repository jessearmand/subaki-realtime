// A standalone persona's memory stays apart on every path that touches mem0.
// The routes run against a stubbed fetch, so this is offline and keyless.

import { afterAll, beforeAll, describe, expect, mock, test } from "bun:test";
import { resolveElevenLabsAgentId } from "@/lib/realtime/elevenlabs-agent";
import { MemoryCallLifecycle } from "./call-lifecycle";

const USER = "tsubaki-00000000-0000-4000-8000-000000000000";

// The routes take the visitor from the signed-in account, never the body.
mock.module("@/lib/auth/require-user", () => ({
  requireUser: async () => ({
    sub: "dev",
    owner: true,
    recordId: "owner",
    dev: true,
    visitorId: USER,
    adopted: true,
  }),
}));
const { POST: ingest } = await import("@/app/api/memory/ingest/route");
const { POST: recall } = await import("@/app/api/memory/recall/route");
const SCOPED = `${USER}.zara`;

const realFetch = globalThis.fetch;
const savedEnv = { mem0: process.env.MEM0_API_KEY, eleven: process.env.ELEVENLABS_API_KEY };
/** Agent that "answered" each conversation id. */
const agents = new Map<string, string>();
const mem0Bodies: { user_id?: string; filters?: { user_id: string } }[] = [];

beforeAll(() => {
  process.env.MEM0_API_KEY = "test";
  process.env.ELEVENLABS_API_KEY = "test";
  globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
    const url = String(input);
    if (new URL(url).origin === "https://api.mem0.ai") {
      mem0Bodies.push(JSON.parse(String(init?.body)));
      return Response.json({ results: [] });
    }
    const id = url.split("/").pop() ?? "";
    return Response.json({
      conversation_id: id,
      agent_id: agents.get(id),
      status: "done",
      user_id: USER,
      transcript: [{ role: "user", message: "I like tea" }],
    });
  }) as typeof fetch;
});

afterAll(() => {
  globalThis.fetch = realFetch;
  process.env.MEM0_API_KEY = savedEnv.mem0;
  process.env.ELEVENLABS_API_KEY = savedEnv.eleven;
  if (savedEnv.mem0 === undefined) delete process.env.MEM0_API_KEY;
  if (savedEnv.eleven === undefined) delete process.env.ELEVENLABS_API_KEY;
});

function post(body: unknown): Request {
  return new Request("http://test.local", { method: "POST", body: JSON.stringify(body) });
}

describe("persona memory", () => {
  test("recall lists under the persona's scope", async () => {
    for (const [persona, expected] of [
      ["zara", SCOPED],
      ["aria", USER],
      [undefined, USER],
    ]) {
      mem0Bodies.length = 0;
      await recall(post({ userId: USER, persona }));
      expect(mem0Bodies[0]?.filters?.user_id).toBe(expected as string);
    }
  });

  test("ingest follows the agent that answered, not the browser's persona", async () => {
    const cases = [
      ["conv_zaraEn", resolveElevenLabsAgentId("zara", "en"), "aria", SCOPED],
      ["conv_zaraJa", resolveElevenLabsAgentId("zara", "ja"), "aria", SCOPED],
      ["conv_ariaEn", resolveElevenLabsAgentId("aria", "en"), "zara", USER],
      // An agent the maps don't know: the browser's persona is all there is.
      ["conv_unknown", "agent_unknown", "zara", SCOPED],
    ] as const;
    for (const [conversationId, agentId, persona, expected] of cases) {
      agents.set(conversationId, agentId ?? "");
      mem0Bodies.length = 0;
      const res = await ingest(post({ userId: USER, conversationId, persona, lang: "en" }));
      expect(res.status).toBe(200);
      expect(mem0Bodies[0]?.user_id).toBe(expected);
    }
  });

  test("the call lifecycle hands the persona to recall and framing", async () => {
    const seen: (string | undefined)[] = [];
    const lifecycle = new MemoryCallLifecycle({
      userId: () => USER,
      recall: async (_userId, persona) => {
        seen.push(persona);
        return ["likes tea"];
      },
      format: (_memories, _lang, persona) => {
        seen.push(persona);
        return null;
      },
      ingest: () => {},
    });
    lifecycle.begin("zara", "en");
    lifecycle.connected("conv_1", () => {});
    await Promise.resolve();
    expect(seen).toEqual(["zara", "zara"]);
  });
});
