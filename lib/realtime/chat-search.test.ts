import { describe, expect, test } from "bun:test";
import { SEARCH_UNAVAILABLE } from "@/lib/firecrawl/config";
import { streamSearchTurn, type ChatMessage } from "./chat-search";

/** An SSE body, cut into small chunks so events split across reads. */
function sse(deltas: unknown[]): ReadableStream<Uint8Array> {
  const text =
    deltas.map((delta) => `data: ${JSON.stringify({ choices: [{ delta }] })}\n\n`).join("") +
    "data: [DONE]\n\n";
  const bytes = new TextEncoder().encode(text);
  return new ReadableStream({
    start(c) {
      for (let i = 0; i < bytes.length; i += 7) c.enqueue(bytes.slice(i, i + 7));
      c.close();
    },
  });
}

async function run(first: unknown[], search: (q: string) => Promise<string>) {
  const asked: ChatMessage[][] = [];
  const stream = streamSearchTurn({
    first: sse(first),
    messages: [{ role: "user", content: "hi" }],
    search,
    followUp: async (messages) => {
      asked.push(messages);
      return sse([{ content: "It is " }, { content: "12°." }]);
    },
  });
  const events = (await new Response(stream).text())
    .split("\n\n")
    .filter(Boolean)
    .map((e) => e.slice("data: ".length));
  const spoken = events
    .filter((e) => e.startsWith("{"))
    .map((e) => JSON.parse(e).choices?.[0]?.delta?.content ?? "")
    .join("");
  return { asked, events, spoken };
}

const call = (args: unknown, name = "web_search") => ({
  tool_calls: [{ index: 0, id: "call1", function: { name, arguments: args } }],
});

describe("streamSearchTurn", () => {
  test("a reply without a tool call passes through", async () => {
    const { asked, events, spoken } = await run([{ content: "こんにちは" }], async () => "x");
    expect(spoken).toBe("こんにちは");
    expect(asked).toHaveLength(0);
    expect(events.at(-1)).toBe("[DONE]");
  });

  test("runs a call streamed in pieces, then speaks the second reply", async () => {
    const queries: string[] = [];
    const { asked, events, spoken } = await run(
      [
        { content: "Let me look." },
        call('{"query":"weather'),
        { tool_calls: [{ index: 0, function: { arguments: ' tokyo"}' } }] },
      ],
      async (q) => {
        queries.push(q);
        return "RESULTS";
      },
    );
    expect(queries).toEqual(["weather tokyo"]);
    expect(events).toContain('{"status":"searching"}');
    expect(spoken).toBe("Let me look. It is 12°.");
    expect(asked[0].slice(1)).toEqual([
      {
        role: "assistant",
        content: "Let me look.",
        tool_calls: [
          {
            id: "call1",
            type: "function",
            function: { name: "web_search", arguments: '{"query":"weather tokyo"}' },
          },
        ],
      },
      { role: "tool", tool_call_id: "call1", name: "web_search", content: "RESULTS" },
    ]);
  });

  test("a failed search, bad arguments or an unknown tool still gets an answer", async () => {
    const boom = async () => {
      throw new Error("down");
    };
    for (const delta of [call({ query: "a" }), call("{oops"), call('{"query":"a"}', "other")]) {
      const { asked, spoken } = await run([delta], boom);
      expect(asked[0].at(-1)?.content).toBe(SEARCH_UNAVAILABLE);
      expect(spoken).toBe("It is 12°.");
    }
  });
});
