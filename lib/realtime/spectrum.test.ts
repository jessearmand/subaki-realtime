import { describe, expect, test } from "bun:test";
import { foldBands, readAnalyserBands, readVoiceRangeBands } from "./spectrum";
import { WAVE_BANDS, approximateBands, easeBands, wavePath } from "./waveform";

const loudest = (bands: Float32Array) => bands.indexOf(Math.max(...bands));
const ys = (d: string) => [...d.matchAll(/ (-?[\d.]+)/g)].map((m) => Number(m[1]));

describe("bands", () => {
  test("a tone lands in the same band whichever layout the bins use", () => {
    const hz = 1200;
    const raw = new Uint8Array(512);
    raw[Math.round(hz / (48000 / 1024))] = 255;
    const voice = new Uint8Array(1024);
    voice[Math.round((hz - 100) / (7900 / 1024))] = 255;
    const a = new Float32Array(WAVE_BANDS);
    const b = new Float32Array(WAVE_BANDS);
    foldBands(raw, 0, 48000 / 1024, a);
    expect(readVoiceRangeBands(voice, b)).toBe(true);
    // log(1200/100) / log(80) * 8 = 4.5
    expect(loudest(a)).toBe(4);
    expect(loudest(b)).toBe(4);
  });

  test("full-scale bins fill every band, including ones narrower than a bin", () => {
    for (const rate of [16000, 24000, 44100, 48000, 96000]) {
      const out = new Float32Array(WAVE_BANDS);
      foldBands(new Uint8Array(512).fill(255), 0, rate / 1024, out);
      expect([...out]).toEqual(Array(WAVE_BANDS).fill(1));
    }
  });

  test("no audio source reports false and leaves the bands alone", () => {
    const out = new Float32Array([0.5]);
    expect(readAnalyserBands(null, out)).toBe(false);
    expect(readVoiceRangeBands(new Uint8Array(0), out)).toBe(false);
    expect(out[0]).toBe(0.5);
  });
});

describe("wave", () => {
  test("silence is a flat line", () => {
    expect(new Set(ys(wavePath(new Float32Array(WAVE_BANDS), 3.2, 212, 28)))).toEqual(
      new Set([14]),
    );
  });

  test("a loud voice moves the line but stays inside the box, pinned at the ends", () => {
    for (let time = 0; time < 5; time += 0.13) {
      const y = ys(wavePath(new Float32Array(WAVE_BANDS).fill(1), time, 212, 28));
      expect(Math.min(...y)).toBeGreaterThanOrEqual(1);
      expect(Math.max(...y)).toBeLessThanOrEqual(27);
      expect(Math.max(...y) - Math.min(...y)).toBeGreaterThan(10);
      expect(y[0]).toBeCloseTo(14);
      expect(y.at(-1)).toBeCloseTo(14);
    }
  });

  test("easing is the same at any frame rate", () => {
    const target = new Float32Array([1]);
    const fast = new Float32Array(1);
    const slow = new Float32Array(1);
    for (let i = 0; i < 12; i++) easeBands(fast, target, 1 / 120);
    for (let i = 0; i < 6; i++) easeBands(slow, target, 1 / 60);
    expect(fast[0]).toBeCloseTo(slow[0], 5);
  });

  test("approximate bands follow the level", () => {
    const quiet = new Float32Array(WAVE_BANDS);
    const loud = new Float32Array(WAVE_BANDS);
    approximateBands(0, 1, quiet);
    approximateBands(1, 1, loud);
    expect(new Set(ys(wavePath(quiet, 1, 212, 28)))).toEqual(new Set([14]));
    for (let b = 0; b < WAVE_BANDS; b++) expect(loud[b]).toBeGreaterThan(quiet[b]);
  });
});
