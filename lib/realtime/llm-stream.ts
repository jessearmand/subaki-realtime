// Reads the SSE body of POST /api/llm: the reply's text as it arrives, and the
// note that the model has gone to search the web.

import { contentText } from "./chat-content";

export type LlmEvent = { type: "text"; text: string } | { type: "searching" };

function parseLine(line: string): LlmEvent | null {
  const trimmed = line.trim();
  if (!trimmed.startsWith("data:")) return null;
  try {
    const data = JSON.parse(trimmed.slice(5));
    if (data?.status === "searching") return { type: "searching" };
    const text = contentText(data?.choices?.[0]?.delta?.content);
    return text ? { type: "text", text } : null;
  } catch {
    return null; // "[DONE]", or a line that isn't JSON
  }
}

export async function* readLlmStream(body: ReadableStream<Uint8Array>): AsyncGenerator<LlmEvent> {
  const reader = body.getReader();
  const decoder = new TextDecoder();
  let pending = "";
  while (true) {
    const { done, value } = await reader.read();
    pending += done ? "\n" : decoder.decode(value, { stream: true });
    const lines = pending.split("\n");
    pending = lines.pop() ?? "";
    for (const line of lines) {
      const event = parseLine(line);
      if (event) yield event;
    }
    if (done) return;
  }
}
