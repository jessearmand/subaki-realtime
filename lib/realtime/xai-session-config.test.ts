import { afterEach, expect, test } from "bun:test";
import { resolveXaiAgent } from "./xai-agent";
import { openXaiAudioContext } from "./xai-audio";

const realAudioContext = globalThis.AudioContext;
afterEach(() => {
  globalThis.AudioContext = realAudioContext;
});

/** Stand in for a device running at `deviceRate`; returns the contexts closed. */
function fakeDevice(deviceRate: number): number[] {
  const closed: number[] = [];
  globalThis.AudioContext = class {
    sampleRate: number;
    constructor(options?: { sampleRate?: number }) {
      this.sampleRate = options?.sampleRate ?? deviceRate;
    }
    async close() {
      closed.push(this.sampleRate);
    }
  } as unknown as typeof AudioContext;
  return closed;
}

test("a device rate xAI accepts is kept", () => {
  for (const rate of [16000, 24000, 44100, 48000]) {
    const closed = fakeDevice(rate);
    expect(openXaiAudioContext().sampleRate).toBe(rate);
    expect(closed).toEqual([]);
  }
});

test("any other device rate falls back to 48 kHz and releases the first context", () => {
  for (const rate of [11025, 88200, 96000, 192000]) {
    const closed = fakeDevice(rate);
    expect(openXaiAudioContext().sampleRate).toBe(48000);
    expect(closed).toEqual([rate]);
  }
});

test("only Japanese sessions hint the transcription language, for every persona", () => {
  for (const id of ["aria", "vesper", undefined]) {
    expect(resolveXaiAgent(id, "ja").languageHint).toBe("ja");
    expect(resolveXaiAgent(id, "en").languageHint).toBeUndefined();
  }
});
