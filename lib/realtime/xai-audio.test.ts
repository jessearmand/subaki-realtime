import { expect, test } from "bun:test";
import { PlaybackQueue } from "./xai-audio";

type FakeSource = { onended: (() => void) | null };

/** Just enough AudioContext to play chunks by hand. */
function fakeContext() {
  const sources: FakeSource[] = [];
  const ctx = {
    sampleRate: 24000,
    destination: {},
    createAnalyser: () => ({}),
    createBuffer: (_: number, length: number) => ({
      getChannelData: () => new Float32Array(length),
    }),
    createBufferSource: () => {
      const source = { onended: null, connect() {}, disconnect() {}, start() {}, stop() {} };
      sources.push(source);
      return source;
    },
  };
  return {
    ctx: ctx as unknown as AudioContext,
    finishChunk: () => sources.at(-1)?.onended?.(),
  };
}

const chunk = () => new Float32Array(4);

test("whenDrained waits for the last queued chunk, then runs once", () => {
  const { ctx, finishChunk } = fakeContext();
  const queue = new PlaybackQueue(ctx);
  let drained = 0;
  queue.enqueue(chunk());
  queue.enqueue(chunk());
  queue.whenDrained(() => drained++);
  finishChunk();
  expect(drained).toBe(0);
  finishChunk();
  expect(drained).toBe(1);
  queue.enqueue(chunk());
  finishChunk();
  expect(drained).toBe(1);
});

test("whenDrained runs at once when nothing is playing", () => {
  let drained = 0;
  new PlaybackQueue(fakeContext().ctx).whenDrained(() => drained++);
  expect(drained).toBe(1);
});

test("a barge-in or a following reply drops the pending drain", () => {
  for (const cut of ["stop", "enqueue"] as const) {
    const { ctx, finishChunk } = fakeContext();
    const queue = new PlaybackQueue(ctx);
    let drained = 0;
    queue.enqueue(chunk());
    queue.whenDrained(() => drained++);
    if (cut === "stop") queue.stop();
    else queue.enqueue(chunk());
    finishChunk();
    finishChunk();
    expect(drained).toBe(0);
  }
});
