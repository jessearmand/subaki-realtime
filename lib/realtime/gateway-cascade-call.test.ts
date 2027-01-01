import { afterAll, afterEach, beforeAll, beforeEach, expect, jest, mock, test } from "bun:test";
import type { TranscriberEvents } from "./gateway-stt";
import type { SessionTurn } from "./types";

let transcriber: TranscriberEvents;
/** Whether each chunk the transcriber was sent had any sound in it. */
let heard: boolean[] = [];
let mic: (chunk: Float32Array) => void;
mock.module("./gateway-stt", () => ({
  GatewayTranscriber: class {
    async open(_model: unknown, _lang: unknown, events: TranscriberEvents) {
      transcriber = events;
    }
    send(chunk: Float32Array) {
      heard.push(chunk.some((sample) => sample !== 0));
    }
    close() {}
  },
}));
mock.module("./gateway-mic", () => ({
  openGatewayMic: async (_ctx: unknown, _over: unknown, onChunk: typeof mic) => {
    mic = onChunk;
    return () => {};
  },
}));

/** Plays nothing until `finish()`, which plays everything to its end. */
class FakeAudioContext {
  static playing: { onended: (() => void) | null }[] = [];
  static finish() {
    for (const src of FakeAudioContext.playing.splice(0)) src.onended?.();
  }
  currentTime = 0;
  sampleRate = 24_000;
  destination = {};
  createAnalyser() {
    return { connect() {}, frequencyBinCount: 8 };
  }
  createBuffer(_channels: number, length: number) {
    return { getChannelData: () => new Float32Array(length) };
  }
  createBufferSource() {
    const src = { onended: null, connect() {}, disconnect() {}, stop() {}, start() {} };
    FakeAudioContext.playing.push(src);
    return src;
  }
  async decodeAudioData() {
    return { getChannelData: () => new Float32Array(2_400) };
  }
  async close() {}
}

const { GatewayCascadeCall } = await import("./gateway-cascade-call");

const realFetch = globalThis.fetch;
const realAudioContext = globalThis.AudioContext;
/** What the language model was sent, one entry per request, without the system prompt. */
let asked: { role: string; content: string }[][] = [];
let answers: string[] = [];
/** The answer's stream fails after its text. */
let breakingAnswer = false;
let failingSpeech: (text: string) => boolean = () => false;
let turns = new Map<string, SessionTurn>();
let settings = { muted: false, voiceBargeIn: false, pushToTalk: false, webSearch: false };
let call: InstanceType<typeof GatewayCascadeCall>;

beforeAll(() => {
  globalThis.AudioContext = FakeAudioContext as unknown as typeof AudioContext;
  globalThis.fetch = (async (url: string, init: RequestInit) => {
    const body = JSON.parse(String(init.body));
    if (url === "/api/gateway/speech") {
      return new Response("audio", { status: failingSpeech(body.text) ? 502 : 200 });
    }
    asked.push(body.messages.slice(1));
    const content = answers.shift() ?? "Fine.";
    const sse = `data: ${JSON.stringify({ choices: [{ delta: { content } }] })}\n\n`;
    if (!breakingAnswer) return new Response(sse);
    const parts = [new TextEncoder().encode(sse)];
    return new Response(
      new ReadableStream({
        pull(stream) {
          const part = parts.shift();
          if (part) stream.enqueue(part);
          else stream.error(new Error("connection lost"));
        },
      }),
    );
  }) as unknown as typeof fetch;
});

afterAll(() => {
  globalThis.fetch = realFetch;
  globalThis.AudioContext = realAudioContext;
});

/** Let every pending promise and stream read run. */
async function settle() {
  for (let i = 0; i < 200; i++) await Promise.resolve();
}

const said = (who: SessionTurn["who"]) =>
  [...turns.values()].filter((turn) => turn.who === who).map((turn) => turn.text);

/** Start a call, with its greeting still playing. */
async function startGreeting() {
  call = new GatewayCascadeCall({
    lang: "en",
    agent: { firstMessage: "Greet them.", instructions: "", maxTokens: 9, temperature: 1 },
    models: { stt: { id: "stt" }, lm: {}, tts: { id: "tts" } },
    settings: () => settings,
    view: {
      setCallState() {},
      setCaption() {},
      putTurn: (turn: SessionTurn) => void turns.set(turn.id, turn),
      dropTurn: (id: string) => void turns.delete(id),
      onEnd() {},
    },
  } as unknown as ConstructorParameters<typeof GatewayCascadeCall>[0]);
  call.start();
  await settle();
}

/** Start a call and hear its greeting, unless `answers` says otherwise. */
async function startCall() {
  await startGreeting();
  FakeAudioContext.finish();
}

beforeEach(() => {
  jest.useFakeTimers();
  FakeAudioContext.playing = [];
  heard = [];
  asked = [];
  answers = ["Hello."];
  breakingAnswer = false;
  failingSpeech = () => false;
  turns = new Map();
  settings = { muted: false, voiceBargeIn: false, pushToTalk: false, webSearch: false };
});

afterEach(() => {
  call.stop();
  jest.useRealTimers();
});

test("a clause that could not be spoken is not remembered as said", async () => {
  await startCall();
  answers = ["The first part is fine. The second part is lost. The third part is fine."];
  failingSpeech = (text) => text.includes("lost");
  transcriber.onFinal("Go on.");
  await settle();
  FakeAudioContext.finish();
  expect(said("agent").at(-1)).toBe("The first part is fine. The third part is fine.");

  transcriber.onFinal("And then?");
  await settle();
  expect(asked.at(-1)?.at(-2)).toEqual({
    role: "assistant",
    content: "The first part is fine. The third part is fine.",
  });
});

test("a reply with no speech at all was never given", async () => {
  await startCall();
  failingSpeech = () => true;
  transcriber.onFinal("Anyone there?");
  await settle();
  expect(said("agent")).toEqual(["Hello."]);
});

test("an answer that breaks off keeps only what was spoken of it", async () => {
  await startCall();
  breakingAnswer = true;
  answers = ["The first part is fine. The second part is cut o"];
  transcriber.onFinal("Go on.");
  await settle();
  FakeAudioContext.finish();
  expect(said("agent").at(-1)).toBe("The first part is fine.");
});

test("a final that comes after the wait for it is not a second question", async () => {
  await startCall();
  transcriber.onPartial("what is the weather");
  jest.advanceTimersByTime(4_000);
  await settle();
  expect(asked).toHaveLength(2);

  // Before the answer is audible or while it plays, the same words change nothing.
  transcriber.onFinal("What is the weather?");
  await settle();
  expect(asked).toHaveLength(2);
  expect(said("user")).toEqual(["what is the weather"]);
  FakeAudioContext.finish();
  expect(said("agent").at(-1)).toBe("Fine.");

  // The next question is heard as usual.
  transcriber.onFinal("Will it snow?");
  await settle();
  expect(asked).toHaveLength(3);
  expect(asked.at(-1)?.at(-1)?.content).toBe("Will it snow?");
});

test("after the wait, only the words not yet answered are new", async () => {
  await startCall();
  settings.voiceBargeIn = true;
  transcriber.onPartial("what is the weather");
  jest.advanceTimersByTime(4_000);
  await settle();
  transcriber.onPartial("What is the weather in Kyoto");
  transcriber.onFinal("What is the weather in Kyoto?");
  await settle();
  expect(said("user").at(-1)).toBe("in Kyoto?");
});

test("a late final after Send does not wait for the next Send", async () => {
  settings.pushToTalk = true;
  await startCall();
  transcriber.onPartial("tell me a story");
  call.sendTurn();
  jest.advanceTimersByTime(2_500);
  await settle();
  FakeAudioContext.finish();
  expect(asked).toHaveLength(2);

  transcriber.onFinal("Tell me a story.");
  transcriber.onFinal("A short one.");
  call.sendTurn();
  await settle();
  expect(asked.at(-1)?.at(-1)?.content).toBe("A short one.");
});

test("with interruptions off, a final from before the answer does not cut it off", async () => {
  await startCall();
  transcriber.onFinal("Tell me a story.");
  await settle();
  transcriber.onFinal("A short one.");
  await settle();
  expect(asked).toHaveLength(2);
  FakeAudioContext.finish();
  expect(said("agent").at(-1)).toBe("Fine.");

  // The next question is heard as usual.
  transcriber.onFinal("Another one.");
  await settle();
  expect(asked).toHaveLength(3);
  expect(asked.at(-1)?.at(-1)?.content).toBe("Another one.");
});

test("with interruptions off, words said while connecting do not cut the greeting off", async () => {
  await startGreeting();
  transcriber.onFinal("Hi there.");
  await settle();
  expect(asked).toHaveLength(1);
  FakeAudioContext.finish();
  expect(said("agent")).toEqual(["Hello."]);
});

test("nor do they when their final never comes", async () => {
  const greeting = startGreeting();
  transcriber.onPartial("hi there"); // before the greeting is audible
  await greeting;
  jest.advanceTimersByTime(4_000);
  await settle();
  expect(asked).toHaveLength(1);
  FakeAudioContext.finish();
  expect(said("agent")).toEqual(["Hello."]);
});

test("with push-to-talk too, words from before the reply do not join the next question", async () => {
  settings.pushToTalk = true;
  await startGreeting();
  transcriber.onFinal("Hi there.");
  FakeAudioContext.finish();

  transcriber.onFinal("Tell me a story.");
  call.sendTurn();
  await settle();
  expect(asked.at(-1)?.at(-1)?.content).toBe("Tell me a story.");
  expect(said("user")).toEqual(["Tell me a story."]);
});

test("with interruptions off, words from before the greeting is audible do not replace it", async () => {
  const greeting = startGreeting();
  transcriber.onFinal("Hi there.");
  await greeting;
  expect(asked).toHaveLength(1);
  FakeAudioContext.finish();
  expect(said("agent")).toEqual(["Hello."]);
  expect(said("user")).toEqual([]);
});

test("nor do they wait for Send with push-to-talk on", async () => {
  settings.pushToTalk = true;
  const greeting = startGreeting();
  transcriber.onFinal("Hi there.");
  await greeting;
  FakeAudioContext.finish();

  transcriber.onFinal("Tell me a story.");
  call.sendTurn();
  await settle();
  expect(said("user")).toEqual(["Tell me a story."]);
});

test("with interruptions off, the transcriber hears nothing until the greeting is over", async () => {
  const greeting = startGreeting();
  await Promise.resolve(); // the mic opens
  const speech = new Float32Array(8).fill(0.5);
  mic(speech); // before the greeting is audible
  await greeting;
  mic(speech); // while it plays
  FakeAudioContext.finish();
  mic(speech);
  expect(heard).toEqual([false, false, true]);
});

test("with interruptions on, words from before the greeting is audible are answered instead", async () => {
  settings.voiceBargeIn = true;
  const greeting = startGreeting();
  transcriber.onFinal("Hi there.");
  await greeting;
  expect(asked).toHaveLength(2);
  expect(said("user")).toEqual(["Hi there."]);
});

test("with interruptions on, a final cuts the answer off", async () => {
  settings.voiceBargeIn = true;
  await startGreeting();
  transcriber.onFinal("Wait.");
  await settle();
  expect(asked).toHaveLength(2);
});
