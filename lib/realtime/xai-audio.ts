// Framework-free Web Audio helpers for the xAI Grok voice engine.
//
// xAI's realtime API exchanges raw PCM16 little-endian audio as base64 strings
// over the WebSocket (no codec). We capture mic Float32 frames, convert to
// PCM16, and base64-encode for `input_audio_buffer.append`; inbound
// `response.output_audio.delta` chunks are the reverse. Sample rate is the
// browser's native AudioContext rate end-to-end — we advertise it to xAI in
// `session.update`, so no resampling is needed (mirrors the xai-cookbook). A
// device rate xAI refuses is the exception: see `openXaiAudioContext`.

import { createVoiceAnalyser } from "./spectrum";

/** Float32 [-1,1] → PCM16 little-endian bytes. */
export function float32ToPcm16Bytes(float32: Float32Array): Uint8Array {
  const pcm16 = new Int16Array(float32.length);
  for (let i = 0; i < float32.length; i++) {
    const s = Math.max(-1, Math.min(1, float32[i]));
    pcm16[i] = s < 0 ? s * 0x8000 : s * 0x7fff;
  }
  return new Uint8Array(pcm16.buffer);
}

/** PCM16 little-endian bytes → Float32 [-1,1]. */
export function pcm16BytesToFloat32(bytes: Uint8Array): Float32Array {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const n = Math.floor(bytes.byteLength / 2);
  const float32 = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const s = view.getInt16(i * 2, true);
    float32[i] = s / (s < 0 ? 0x8000 : 0x7fff);
  }
  return float32;
}

/** Float32 [-1,1] → PCM16 → base64. */
export function float32ToPcm16Base64(float32: Float32Array): string {
  return arrayBufferToBase64(float32ToPcm16Bytes(float32).buffer as ArrayBuffer);
}

/** base64 PCM16 → Float32 [-1,1]. */
export function base64Pcm16ToFloat32(base64: string): Float32Array {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  const pcm16 = new Int16Array(bytes.buffer);
  const float32 = new Float32Array(pcm16.length);
  for (let i = 0; i < pcm16.length; i++) {
    float32[i] = pcm16[i] / (pcm16[i] < 0 ? 0x8000 : 0x7fff);
  }
  return float32;
}

function arrayBufferToBase64(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer);
  let binary = "";
  // Chunk to stay well under the argument-count limit of String.fromCharCode.
  const CHUNK = 0x8000;
  for (let i = 0; i < bytes.byteLength; i += CHUNK) {
    binary += String.fromCharCode(...bytes.subarray(i, i + CHUNK));
  }
  return btoa(binary);
}

/** The PCM rates xAI accepts. It rejects the whole audio config for any other. */
const XAI_PCM_RATES: readonly number[] = [8000, 16000, 22050, 24000, 32000, 44100, 48000];
const XAI_MAX_RATE = 48000;

/**
 * An AudioContext at a rate xAI accepts: the device's own where possible, else
 * 48 kHz, with the browser resampling (96 kHz and 192 kHz audio interfaces).
 */
export function openXaiAudioContext(): AudioContext {
  const native = new AudioContext();
  if (XAI_PCM_RATES.includes(native.sampleRate)) return native;
  void native.close();
  return new AudioContext({ sampleRate: XAI_MAX_RATE });
}

/**
 * Bounded FIFO of base64 PCM16 `input_audio_buffer.append` chunks captured
 * BEFORE the xAI session is configured.
 *
 * xAI's "parallel initialization" guidance: open the mic immediately (in
 * parallel with the token mint + WS connect), buffer the user's early speech
 * client-side, then flush it the instant `session.updated` arrives — so the
 * first words spoken right after pressing CALL aren't lost. Capacity-bounded so
 * a stalled or failed configuration can't grow memory without limit (the oldest
 * chunk is dropped past `maxChunks`).
 */
export class EarlyAudioBuffer {
  private chunks: string[] = [];
  private readonly maxChunks: number;

  /** @param maxChunks default 50 ≈ 5 s at 100 ms/chunk. */
  constructor(maxChunks = 50) {
    this.maxChunks = maxChunks;
  }

  push(base64: string): void {
    this.chunks.push(base64);
    if (this.chunks.length > this.maxChunks) this.chunks.shift();
  }

  /** Return everything buffered (in order) and reset — flush on session ready. */
  drain(): string[] {
    const out = this.chunks;
    this.chunks = [];
    return out;
  }

  clear(): void {
    this.chunks = [];
  }

  get size(): number {
    return this.chunks.length;
  }
}

/** Root-mean-square level of a frame, ~0..1. */
export function calculateRms(float32: Float32Array): number {
  let sum = 0;
  for (let i = 0; i < float32.length; i++) sum += float32[i] * float32[i];
  return Math.sqrt(sum / float32.length);
}

/** A reply that `PlaybackQueue.stop()` cut short, and how much of it was heard. */
export interface CutReply {
  item: string;
  heardMs: number;
}

/**
 * Gap-less playback of streamed PCM16 chunks via chained AudioBufferSourceNodes.
 * `stop()` clears the queue + kills the current source for barge-in. `level`
 * exposes the currently-playing chunk's RMS so the orb can react to TTS output.
 */
export class PlaybackQueue {
  /** Passive tap on what is playing, for the waveform. */
  readonly analyser: AnalyserNode;
  private ctx: AudioContext;
  private queue: { samples: Float32Array; item?: string }[] = [];
  private playing = false;
  private current: AudioBufferSourceNode | null = null;
  private _level = 0;
  /**
   * The conversation item being played, and how much of it has finished. Kept
   * when the queue runs dry, since the provider may still be sending the reply.
   */
  private item: string | undefined;
  private heardSec = 0;
  private startedAt = 0;
  private onDrained: (() => void) | null = null;
  private bufferRate: number;

  /**
   * @param bufferRate sample rate of the incoming PCM chunks. Defaults to the
   * context rate (xAI/OpenAI negotiate the native rate); engines with a fixed
   * output rate (Gemini: 24 kHz) pass it here and Web Audio resamples each
   * AudioBuffer to the context rate on playback.
   */
  constructor(ctx: AudioContext, bufferRate?: number) {
    this.ctx = ctx;
    this.bufferRate = bufferRate ?? ctx.sampleRate;
    this.analyser = createVoiceAnalyser(ctx);
  }

  /** @param item the conversation item the chunk belongs to, for `stop()` to report. */
  enqueue(samples: Float32Array, item?: string): void {
    this.onDrained = null; // more speech: the reply that was finishing goes on
    this.queue.push({ samples, item });
    if (!this.playing) {
      this.playing = true;
      this.playNext();
    }
  }

  private playNext(): void {
    const chunk = this.queue.shift();
    if (!chunk) {
      this.playing = false;
      this.current = null;
      this._level = 0;
      const drained = this.onDrained;
      this.onDrained = null;
      if (drained) this.forgetItem();
      drained?.();
      return;
    }
    const { samples, item } = chunk;
    if (item !== this.item) {
      this.item = item;
      this.heardSec = 0;
    }
    const buffer = this.ctx.createBuffer(1, samples.length, this.bufferRate);
    buffer.getChannelData(0).set(samples);
    const source = this.ctx.createBufferSource();
    source.buffer = buffer;
    source.connect(this.ctx.destination);
    source.connect(this.analyser);
    this.current = source;
    this._level = calculateRms(samples);
    this.startedAt = this.ctx.currentTime;
    source.onended = () => {
      // `stop()` also ends the source, after a following reply may have started.
      if (this.current !== source) return;
      this.current = null;
      this.heardSec += samples.length / this.bufferRate;
      this.playNext();
    };
    source.start();
  }

  /**
   * Call when the provider has sent the whole reply. Runs `cb` once everything
   * queued has been heard, or now if nothing is playing.
   * The provider finishes sending a reply well before the visitor finishes hearing
   * it. Dropped by `stop()` and by further audio.
   */
  whenDrained(cb: () => void): void {
    if (this.playing) {
      this.onDrained = cb;
      return;
    }
    this.forgetItem();
    cb();
  }

  /** The reply was heard to its end, so `stop()` has nothing left to cut. */
  private forgetItem(): void {
    this.item = undefined;
    this.heardSec = 0;
  }

  /**
   * Barge-in: stop now and drop anything queued. Returns the replies this cut
   * short, in playing order; one still waiting in the queue was heard for 0 ms.
   * A reply counts as cut in a gap between its chunks too, until `whenDrained`.
   */
  stop(): CutReply[] {
    const cut = new Map<string, number>();
    if (this.item) {
      const playing = this.current ? this.ctx.currentTime - this.startedAt : 0;
      const heardSec = this.heardSec + playing;
      cut.set(this.item, Math.max(0, Math.floor(heardSec * 1000)));
    }
    for (const { item } of this.queue) if (item && !cut.has(item)) cut.set(item, 0);
    if (this.current) {
      try {
        this.current.stop();
        this.current.disconnect();
      } catch {
        // already stopped
      }
      this.current = null;
    }
    this.onDrained = null;
    this.queue = [];
    this.playing = false;
    this._level = 0;
    this.forgetItem();
    return [...cut].map(([item, heardMs]) => ({ item, heardMs }));
  }

  get level(): number {
    return this._level;
  }

  get isPlaying(): boolean {
    return this.playing;
  }
}
