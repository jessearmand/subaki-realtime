// Server-only: web search inside one cascade LM turn (app/api/llm).
//
// The LM is offered the web_search function. If its streamed reply calls it,
// this runs the search, asks the LM again with the results, and streams that
// reply on, all in the one SSE response the browser is already reading. The
// browser sees ordinary content deltas, plus one `{"status":"searching"}` event
// for the caption.

import {
  SEARCH_UNAVAILABLE,
  WEB_SEARCH_DESCRIPTION,
  WEB_SEARCH_PARAMETERS,
  WEB_SEARCH_TOOL_NAME,
  searchQueryFrom,
} from "@/lib/firecrawl/config";
import { contentText } from "./chat-content";

export const SEARCH_CHAT_TOOL = {
  type: "function",
  function: {
    name: WEB_SEARCH_TOOL_NAME,
    description: WEB_SEARCH_DESCRIPTION,
    parameters: WEB_SEARCH_PARAMETERS,
  },
} as const;

interface ToolCall {
  id: string;
  type: "function";
  function: { name: string; arguments: string };
}

export type ChatMessage =
  | { role: string; content: string }
  | { role: "assistant"; content: string; tool_calls: ToolCall[] }
  | { role: "tool"; tool_call_id: string; name: string; content: string };

interface ChatDelta {
  content?: unknown;
  tool_calls?: Array<{
    index?: number;
    id?: string;
    function?: { name?: string; arguments?: unknown };
  }>;
}

/** The deltas of an OpenAI-compatible chat stream. */
async function* readDeltas(body: ReadableStream<Uint8Array>): AsyncGenerator<ChatDelta> {
  const reader = body.getReader();
  const decoder = new TextDecoder();
  let buf = "";
  try {
    while (true) {
      const { done, value } = await reader.read();
      buf += done ? "\n" : decoder.decode(value, { stream: true });
      const lines = buf.split("\n");
      buf = lines.pop() ?? "";
      for (const line of lines) {
        const data = line.trim().replace(/^data:\s*/, "");
        if (!data.startsWith("{")) continue; // blank, comment, or [DONE]
        try {
          const delta = JSON.parse(data)?.choices?.[0]?.delta as ChatDelta | undefined;
          if (delta) yield delta;
        } catch {
          // a malformed event: skip it, as the browser does
        }
      }
      if (done) return;
    }
  } finally {
    void reader.cancel().catch(() => {});
  }
}

export interface SearchTurn {
  /** The LM's first reply, streaming. */
  first: ReadableStream<Uint8Array>;
  messages: ChatMessage[];
  /** Ask the LM again with the results; it must not call a tool this time. */
  followUp: (messages: ChatMessage[]) => Promise<ReadableStream<Uint8Array>>;
  /** Results as text for the LM. */
  search: (query: string) => Promise<string>;
}

async function* turnEvents(turn: SearchTurn): AsyncGenerator<string> {
  const say = (content: string) => JSON.stringify({ choices: [{ delta: { content } }] });
  const calls: ToolCall[] = [];
  let spoken = "";
  for await (const delta of readDeltas(turn.first)) {
    const text = contentText(delta.content);
    if (text) {
      spoken += text;
      yield say(text);
    }
    for (const part of delta.tool_calls ?? []) {
      // A call streams in pieces under one index: id and name, then arguments.
      const call = (calls[part.index ?? 0] ??= {
        id: "",
        type: "function",
        function: { name: "", arguments: "" },
      });
      if (part.id) call.id = part.id;
      if (part.function?.name) call.function.name = part.function.name;
      const args = part.function?.arguments;
      if (typeof args === "string") call.function.arguments += args;
      else if (args) call.function.arguments = JSON.stringify(args);
    }
  }
  const made = calls.filter(Boolean);
  if (made.length) {
    yield JSON.stringify({ status: "searching" });
    const outputs = await Promise.all(
      made.map(async (call): Promise<ChatMessage> => {
        const query =
          call.function.name === WEB_SEARCH_TOOL_NAME
            ? searchQueryFrom(call.function.arguments)
            : null;
        const content = query
          ? await turn.search(query).catch(() => SEARCH_UNAVAILABLE)
          : SEARCH_UNAVAILABLE;
        return { role: "tool", tool_call_id: call.id, name: call.function.name, content };
      }),
    );
    const next = await turn.followUp([
      ...turn.messages,
      { role: "assistant", content: spoken, tool_calls: made },
      ...outputs,
    ]);
    // "Let me look that up." and the answer are two sentences.
    if (spoken) yield say(" ");
    for await (const delta of readDeltas(next)) {
      const text = contentText(delta.content);
      if (text) yield say(text);
    }
  }
  yield "[DONE]";
}

/** The whole turn as one SSE body. */
export function streamSearchTurn(turn: SearchTurn): ReadableStream<Uint8Array> {
  const events = turnEvents(turn);
  const encoder = new TextEncoder();
  return new ReadableStream({
    async pull(controller) {
      try {
        const { done, value } = await events.next();
        if (done) controller.close();
        else controller.enqueue(encoder.encode(`data: ${value}\n\n`));
      } catch (err) {
        controller.error(err);
      }
    },
    async cancel() {
      await events.return(undefined);
    },
  });
}
