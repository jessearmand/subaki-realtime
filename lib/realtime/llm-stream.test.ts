import { expect, test } from "bun:test";
import { readLlmStream, type LlmEvent } from "./llm-stream";

async function read(chunks: Uint8Array[]): Promise<LlmEvent[]> {
  const events: LlmEvent[] = [];
  for await (const e of readLlmStream(new Response(new Blob(chunks as BlobPart[])).body!)) {
    events.push(e);
  }
  return events;
}

const delta = (content: string) => `data: ${JSON.stringify({ choices: [{ delta: { content } }] })}`;

test("text and the search note come out, the rest is skipped", async () => {
  const sse = [
    `data: {"status":"searching"}`,
    ": comment",
    delta("椿の"),
    `data: {"choices":[{"delta":{"reasoning":"hm"}}]}`,
    "data: not json",
    delta("花"),
    "data: [DONE]",
  ].join("\n\n");
  expect(await read([new TextEncoder().encode(sse)])).toEqual([
    { type: "searching" },
    { type: "text", text: "椿の" },
    { type: "text", text: "花" },
  ]);
});

test("a last line without a newline, and characters split between chunks, survive", async () => {
  const bytes = new TextEncoder().encode(delta("椿"));
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      for (const byte of bytes) controller.enqueue(new Uint8Array([byte]));
      controller.close();
    },
  });
  const events: LlmEvent[] = [];
  for await (const e of readLlmStream(stream)) events.push(e);
  expect(events).toEqual([{ type: "text", text: "椿" }]);
});
