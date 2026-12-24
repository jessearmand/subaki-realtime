import { expect, test } from "bun:test";
import { PlaybackQueue } from "./xai-audio";

type FakeSource = { onended: (() => void) | null };

/** Just enough AudioContext to play chunks by hand. */
function fakeContext() {
  const sources: FakeSource[] = [];
  const ctx = {
    sampleRate: 24000,
    currentTime: 0,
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
    sources,
    playFor: (sec: number) => {
      ctx.currentTime += sec;
    },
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

const second = () => new Float32Array(24000);

test("stop reports how much of each reply was heard", () => {
  const { ctx, finishChunk, playFor } = fakeContext();
  const queue = new PlaybackQueue(ctx);
  queue.enqueue(second(), "a");
  queue.enqueue(second(), "a");
  queue.enqueue(second(), "b");
  playFor(1);
  finishChunk();
  playFor(0.25);
  expect(queue.stop()).toEqual([
    { item: "a", heardMs: 1250 },
    { item: "b", heardMs: 0 },
  ]);
  expect(queue.stop()).toEqual([]);
});

test("each reply is timed from its own start, and a finished one isn't cut", () => {
  const { ctx, finishChunk, playFor } = fakeContext();
  const queue = new PlaybackQueue(ctx);
  queue.enqueue(second(), "a");
  queue.enqueue(second(), "b");
  playFor(1);
  finishChunk();
  playFor(0.5);
  expect(queue.stop()).toEqual([{ item: "b", heardMs: 500 }]);
});

test("a reply is still cut in a gap between its chunks", () => {
  const { ctx, finishChunk, playFor } = fakeContext();
  const queue = new PlaybackQueue(ctx);
  queue.enqueue(second(), "a");
  playFor(1);
  finishChunk();
  playFor(3); // silence while xAI sends the rest: not heard
  expect(queue.stop()).toEqual([{ item: "a", heardMs: 1000 }]);
  expect(queue.stop()).toEqual([]);
});

test("a reply that goes on after a gap keeps its place", () => {
  const { ctx, finishChunk, playFor } = fakeContext();
  const queue = new PlaybackQueue(ctx);
  queue.enqueue(second(), "a");
  playFor(1);
  finishChunk();
  playFor(3);
  queue.enqueue(second(), "a");
  playFor(0.5);
  expect(queue.stop()).toEqual([{ item: "a", heardMs: 1500 }]);
});

test("a reply heard to its end isn't cut, whichever finishes last", () => {
  for (const last of ["playback", "generation"] as const) {
    const { ctx, finishChunk } = fakeContext();
    const queue = new PlaybackQueue(ctx);
    queue.enqueue(second(), "a");
    if (last === "generation") finishChunk();
    queue.whenDrained(() => {});
    if (last === "playback") finishChunk();
    expect(queue.stop()).toEqual([]);
  }
});

test("the end of a stopped chunk doesn't disturb the reply that follows", () => {
  const { ctx, sources } = fakeContext();
  const queue = new PlaybackQueue(ctx);
  queue.enqueue(second(), "a");
  queue.stop();
  queue.enqueue(second(), "b");
  queue.enqueue(second(), "b");
  sources[0]?.onended?.(); // the browser reports the stop late
  expect(sources).toHaveLength(2);
  expect(queue.stop()).toEqual([{ item: "b", heardMs: 0 }]);
});
