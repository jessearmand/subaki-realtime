import { expect, test } from "bun:test";
import { ScheduledPlaybackQueue } from "./scheduled-playback";

const RATE = 1000; // one sample per millisecond

/** An AudioContext on a hand-driven clock: advancing it ends the sources it passes. */
function fakeContext() {
  let sources: { end: number; onended: (() => void) | null }[] = [];
  const ctx = {
    currentTime: 0,
    sampleRate: RATE,
    destination: {},
    createAnalyser: () => ({ connect() {} }),
    createBuffer: (_channels: number, length: number) => ({
      length,
      getChannelData: () => new Float32Array(length),
    }),
    createBufferSource: () => {
      const source = {
        buffer: null as { length: number } | null,
        end: Infinity,
        onended: null as (() => void) | null,
        connect() {},
        disconnect() {},
        stop() {},
        start(when: number) {
          source.end = when + (source.buffer?.length ?? 0) / RATE;
          sources.push(source);
        },
      };
      return source;
    },
  };
  const advanceTo = (seconds: number) => {
    ctx.currentTime = seconds;
    const done = sources.filter((s) => s.end <= seconds + 1e-9);
    sources = sources.filter((s) => !done.includes(s));
    for (const s of done) s.onended?.();
  };
  return { ctx: ctx as unknown as AudioContext, advanceTo };
}

function queueWithLead(leadMs: number) {
  const { ctx, advanceTo } = fakeContext();
  return { queue: new ScheduledPlaybackQueue(ctx, leadMs), advanceTo };
}

const ms = (n: number) => new Float32Array(n);

test("stop reports what was heard of each reply, without the jitter buffer", () => {
  const { queue, advanceTo } = queueWithLead(100);
  queue.enqueue(ms(400), "a");
  queue.enqueue(ms(400), "a");
  queue.enqueue(ms(400), "b");
  advanceTo(0.65); // 100 ms lead, then 550 ms of speech
  const cut = queue.stop();
  expect(cut.map((c) => c.item)).toEqual(["a", "b"]);
  expect(cut[0].heardMs).toBeCloseTo(550, -1);
  expect(cut[1].heardMs).toBe(0);
  expect(queue.stop()).toEqual([]);
});

test("a reply still being sent counts as cut in a gap between its chunks", () => {
  const { queue, advanceTo } = queueWithLead(0);
  queue.enqueue(ms(200), "a");
  advanceTo(1);
  expect(queue.isPlaying).toBe(false);
  expect(queue.stop()[0].item).toBe("a");
});

test("a reply heard to its end leaves nothing to cut", () => {
  const { queue, advanceTo } = queueWithLead(0);
  let drained = 0;
  queue.enqueue(ms(200), "a");
  queue.whenDrained(() => drained++);
  expect(drained).toBe(0);
  advanceTo(1);
  expect(drained).toBe(1);
  expect(queue.stop()).toEqual([]);
});

test("further audio and stop both drop a pending drain", () => {
  const { queue, advanceTo } = queueWithLead(0);
  let drained = 0;
  queue.enqueue(ms(200), "a");
  queue.whenDrained(() => drained++);
  queue.enqueue(ms(200), "a");
  advanceTo(1);
  queue.enqueue(ms(200), "b");
  queue.whenDrained(() => drained++);
  queue.stop();
  advanceTo(2);
  expect(drained).toBe(0);
});
