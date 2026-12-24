// Frequency bands of the agent's voice, for the waveform under the orb.
//
// The FFT is the browser's own (AnalyserNode), so there is no library here. An
// engine taps its playback with a passive analyser; this folds the bins into a
// few bands spaced evenly by pitch, which is how speech spreads over them.

/** The range speech uses. The ElevenLabs SDK reports exactly this range. */
export const VOICE_MIN_HZ = 100;
export const VOICE_MAX_HZ = 8000;

/**
 * Fills `out` with 0..1 band levels, low to high, and returns true. Returns
 * false, leaving `out` alone, when the engine has no audio to analyse.
 */
export type ReadBands = (out: Float32Array) => boolean;

/**
 * Fold linearly spaced byte bins into `out.length` log-spaced voice bands.
 * `startHz` is the frequency of the first bin, `hzPerBin` the spacing.
 */
export function foldBands(
  bins: Uint8Array,
  startHz: number,
  hzPerBin: number,
  out: Float32Array,
): void {
  const ratio = VOICE_MAX_HZ / VOICE_MIN_HZ;
  const binAt = (hz: number) => Math.round((hz - startHz) / hzPerBin);
  for (let b = 0; b < out.length; b++) {
    const lo = Math.max(0, binAt(VOICE_MIN_HZ * ratio ** (b / out.length)));
    // The low bands can be narrower than one bin: always read at least one.
    const hi = Math.max(lo + 1, binAt(VOICE_MIN_HZ * ratio ** ((b + 1) / out.length)));
    const end = Math.min(hi, bins.length);
    let sum = 0;
    for (let i = lo; i < end; i++) sum += bins[i];
    out[b] = end > lo ? sum / (end - lo) / 255 : 0;
  }
}

const binBuffers = new WeakMap<AnalyserNode, Uint8Array<ArrayBuffer>>();

/** Read the bands of an analyser's current frame. */
export function readAnalyserBands(analyser: AnalyserNode | null, out: Float32Array): boolean {
  if (!analyser) return false;
  let bins = binBuffers.get(analyser);
  if (!bins) {
    bins = new Uint8Array(analyser.frequencyBinCount);
    binBuffers.set(analyser, bins);
  }
  analyser.getByteFrequencyData(bins);
  foldBands(bins, 0, analyser.context.sampleRate / analyser.fftSize, out);
  return true;
}

/** Read bands from bins that already cover only the voice range (ElevenLabs SDK). */
export function readVoiceRangeBands(bins: Uint8Array, out: Float32Array): boolean {
  if (bins.length === 0) return false;
  foldBands(bins, VOICE_MIN_HZ, (VOICE_MAX_HZ - VOICE_MIN_HZ) / bins.length, out);
  return true;
}

/** A passive analyser for a playback queue: sources feed it, it feeds nothing. */
export function createVoiceAnalyser(ctx: AudioContext): AnalyserNode {
  const analyser = ctx.createAnalyser();
  analyser.fftSize = 1024;
  return analyser;
}
