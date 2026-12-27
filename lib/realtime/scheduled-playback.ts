// Sample-accurate playback for CONTINUOUS realtime PCM streams (PersonaPlex).
//
// Why not PlaybackQueue (xai-audio.ts)? That queue starts chunk N+1 from chunk
// N's `onended` callback — a main-thread event that fires 1–10ms late. xAI's
// large turn-based deltas hide that; PersonaPlex delivers 80ms frames paced at
// realtime, so EVERY frame boundary picks up an audible micro-gap and any
// slightly-late frame underruns — a crackle every 80ms (the bundled
// personaplex-mlx client solves this with an AudioWorklet jitter buffer).
//
// This queue instead schedules every chunk at an exact position on the
// AudioContext clock (`source.start(when)`): back-to-back chunks are
// sample-contiguous regardless of main-thread latency. A small `lead` (jitter
// buffer) delays the stream start so network/pacing jitter up to that lead
// never underruns; on underrun (a chunk arrives after its slot passed) the
// stream re-anchors with the same lead — one gap, not a crackle.
//
// Both AI Gateway engines use it for turn-based replies: Muse sends its replies at
// about the pace they play, and the cascade queues whole clauses back to back. For
// that it takes the item (a conversation item, a clause) a chunk belongs to, and
// reports, like PlaybackQueue, what `stop()` cut and when a reply has been heard.

import { createVoiceAnalyser } from "./spectrum";
import { calculateRms, type CutReply } from "./xai-audio";

interface ScheduledChunk {
  start: number;
  end: number;
  rms: number;
  item?: string;
  src: AudioBufferSourceNode;
}

export class ScheduledPlaybackQueue {
  /** Passive tap on what is playing, for the waveform. */
  readonly analyser: AnalyserNode;
  private ctx: AudioContext;
  private readonly leadS: number;
  /** Context-clock position where the next chunk will be scheduled. */
  private nextTime = 0;
  private scheduled: ScheduledChunk[] = [];
  /** Seconds heard of each conversation item, until its reply is known to be over. */
  private heard = new Map<string, number>();
  private onDrained: (() => void) | null = null;

  /** @param leadMs initial jitter buffer — absorbs inter-chunk arrival jitter. */
  constructor(ctx: AudioContext, leadMs = 160) {
    this.ctx = ctx;
    this.leadS = leadMs / 1000;
    this.analyser = createVoiceAnalyser(ctx);
  }

  /** @param item the conversation item the chunk belongs to, for `stop()` to report. */
  enqueue(chunk: Float32Array, item?: string): void {
    if (chunk.length === 0) return;
    this.onDrained = null; // more speech: the reply that was finishing goes on
    if (item && !this.heard.has(item)) this.heard.set(item, 0);
    const now = this.ctx.currentTime;
    // Fresh stream or underrun (our slot already passed) — re-anchor with lead.
    if (this.nextTime < now + 0.005) this.nextTime = now + this.leadS;

    const buffer = this.ctx.createBuffer(1, chunk.length, this.ctx.sampleRate);
    buffer.getChannelData(0).set(chunk);
    const src = this.ctx.createBufferSource();
    src.buffer = buffer;
    src.connect(this.ctx.destination);
    src.connect(this.analyser);

    const entry: ScheduledChunk = {
      start: this.nextTime,
      end: this.nextTime + chunk.length / this.ctx.sampleRate,
      rms: calculateRms(chunk),
      item,
      src,
    };
    this.scheduled.push(entry);
    src.onended = () => {
      const i = this.scheduled.indexOf(entry);
      if (i >= 0) this.scheduled.splice(i, 1);
      this.addHeard(entry, entry.end - entry.start);
      if (this.scheduled.length === 0 && this.onDrained) this.drained(this.onDrained);
    };
    src.start(this.nextTime);
    this.nextTime = entry.end;
  }

  /**
   * Call when the provider has sent the whole reply. Runs `cb` once everything
   * scheduled has been heard, or now if nothing is. Dropped by `stop()` and by
   * further audio.
   */
  whenDrained(cb: () => void): void {
    if (this.scheduled.length > 0) this.onDrained = cb;
    else this.drained(cb);
  }

  /** The reply was heard to its end, so `stop()` has nothing left to cut. */
  private drained(cb: () => void): void {
    this.onDrained = null;
    this.heard.clear();
    cb();
  }

  private addHeard({ item }: ScheduledChunk, seconds: number): void {
    if (item) this.heard.set(item, (this.heard.get(item) ?? 0) + seconds);
  }

  /**
   * Barge-in/teardown: stop everything scheduled and reset the clock anchor.
   * Returns the replies this cut short, in playing order, and how much of each
   * was heard. A reply counts as cut in a gap between its chunks too, until
   * `whenDrained`.
   */
  stop(): CutReply[] {
    const now = this.ctx.currentTime;
    for (const e of this.scheduled) {
      this.addHeard(e, Math.max(0, Math.min(now, e.end) - e.start));
      e.src.onended = null;
      try {
        e.src.stop();
        e.src.disconnect();
      } catch {
        // already stopped
      }
    }
    this.scheduled = [];
    this.nextTime = 0;
    this.onDrained = null;
    const cut = [...this.heard].map(([item, sec]) => ({ item, heardMs: Math.floor(sec * 1000) }));
    this.heard.clear();
    return cut;
  }

  /** RMS of the chunk playing right now (0 when idle) — drives the orb. */
  get level(): number {
    const t = this.ctx.currentTime;
    const e = this.scheduled.find((c) => t >= c.start && t < c.end);
    return e ? e.rms : 0;
  }

  get isPlaying(): boolean {
    const t = this.ctx.currentTime;
    return this.scheduled.some((c) => c.end > t);
  }
}
