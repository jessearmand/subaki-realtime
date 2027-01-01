// One call on the VERCEL CASCADE row: the visitor's speech is transcribed, a
// language model answers, and each clause of the answer is spoken as soon as it
// is complete. All three models come from the gateway and are chosen separately
// (gateway-cascade-config.ts).
//
// Turn-taking:
//   - The transcriber decides when the visitor's turn is over. It may do so at
//     a pause in mid-thought, so until the answer is audible more speech takes
//     the turn back, and both parts are answered together.
//   - While the persona speaks, the transcriber hears silence unless the visitor
//     turned on voice interruptions (Settings): on speakers it would otherwise
//     transcribe the persona. Never nothing, because the session would lapse.
//     The greeting answers nobody, so this holds from the start of the call.
//   - Push-to-talk collects finished transcripts until Send.
//
// A call is used once. The hook makes a new one per start(), so nothing late
// from an old call can reach a new one.

import { SIGN_IN_EXPIRED_CAPTION, SignInExpiredError, apiFetch } from "@/lib/auth/api-fetch";
import type { Lang } from "@/lib/lang";
import { CascadeHistory } from "./cascade-history";
import { nextClause } from "./clauses";
import type { CascadeAgentConfig } from "./cascade-agent";
import type { GatewayCascadeModels } from "./gateway-cascade-config";
import { openGatewayMic } from "./gateway-mic";
import { GATEWAY_SAMPLE_RATE } from "./gateway-protocol";
import { GatewayTranscriber } from "./gateway-stt";
import { tokenFailureCaption } from "./gateway-token";
import { readLlmStream } from "./llm-stream";
import { LateTranscripts } from "./late-transcript";
import { micFailureCaption } from "./mic-capture";
import { ScheduledPlaybackQueue } from "./scheduled-playback";
import type { CallState, SessionTurn } from "./types";
import { calculateRms } from "./xai-audio";

/** Clauses arrive whole, so playback needs no real jitter buffer. */
const PLAYBACK_LEAD_MS = 40;
const INTERRUPTED_MS = 600;
/** A partial transcript with no final after this long is taken as it stands. */
const FINAL_TIMEOUT_MS = 4_000;
/** After Send, the wait for the transcriber to finish the last words. */
const SEND_TIMEOUT_MS = 2_500;
const MAX_STT_RECONNECTS = 2;
const STT_RECONNECT_DELAY_MS = 500;
/** A transcriber that lasted this long was healthy: its end costs no retry. */
const STT_HEALTHY_MS = 15_000;

/** Settings that can change during a call. */
export interface CascadeCallSettings {
  muted: boolean;
  voiceBargeIn: boolean;
  pushToTalk: boolean;
  webSearch: boolean;
}

export interface CascadeCallView {
  setCallState: (state: CallState) => void;
  setCaption: (caption: string) => void;
  /** Add the turn, or replace the one with its id. */
  putTurn: (turn: SessionTurn) => void;
  dropTurn: (id: string) => void;
  /** The call ended by itself. */
  onEnd: (caption: string) => void;
}

export interface CascadeCallOptions {
  personaId?: string;
  lang: Lang;
  agent: CascadeAgentConfig;
  models: GatewayCascadeModels;
  settings: () => CascadeCallSettings;
  view: CascadeCallView;
}

/** An answer in progress. */
interface Reply {
  id: string;
  abort: AbortController;
  text: string;
  /** In speaking order. A clause's index is its playback item. */
  clauses: string[];
  /** The clauses that went to playback; one whose synthesis failed never does. */
  spoken: string;
  audible: boolean;
}

export class GatewayCascadeCall {
  private readonly ctx = new AudioContext({ sampleRate: GATEWAY_SAMPLE_RATE });
  private readonly playback = new ScheduledPlaybackQueue(this.ctx, PLAYBACK_LEAD_MS);
  private readonly history: CascadeHistory;
  private readonly opts: CascadeCallOptions;
  private closeMic: (() => void) | null = null;
  private stt: GatewayTranscriber | null = null;
  private sttRetries = 0;
  private reply: Reply | null = null;
  private over = false;
  private state: CallState = "connecting";
  private turnSeq = 0;
  /** The visitor's turn that is still unanswered. */
  private userTurn: { id: string; text: string } | null = null;
  /** Push-to-talk: transcripts waiting for Send. */
  private held = "";
  /** The latest partial transcript: the words not taken yet, and as received. */
  private partial = "";
  private rawPartial = "";
  private readonly late = new LateTranscripts();
  /** Send was pressed; the transcriber hears silence so that it finishes. */
  private sending = false;
  private finalTimer?: ReturnType<typeof setTimeout>;
  private stateTimer?: ReturnType<typeof setTimeout>;
  private retryTimer?: ReturnType<typeof setTimeout>;
  /** Mic level, 0 while muted. */
  inputLevel = 0;

  constructor(opts: CascadeCallOptions) {
    this.opts = opts;
    this.history = new CascadeHistory(opts.lang);
  }

  get outputLevel(): number {
    return this.playback.level;
  }

  get analyser(): AnalyserNode {
    return this.playback.analyser;
  }

  start(): void {
    openGatewayMic(this.ctx, () => this.over, this.onMicChunk)
      .then((close) => (this.closeMic = close))
      .catch((err: unknown) => this.fail(micFailureCaption(err)));
    void this.openTranscriber();
    this.history.user(this.opts.agent.firstMessage);
    void this.answer();
  }

  stop(): void {
    this.over = true;
    clearTimeout(this.finalTimer);
    clearTimeout(this.stateTimer);
    clearTimeout(this.retryTimer);
    this.reply?.abort.abort();
    this.reply = null;
    this.closeMic?.();
    this.stt?.close();
    this.playback.stop();
    void this.ctx.close();
  }

  /** The interrupt button. */
  interrupt(): void {
    if (this.reply?.audible) this.cutReply();
  }

  /** The Send button: answer what has been said so far. */
  sendTurn(): void {
    if (this.state !== "listening" || this.sending) return;
    if (this.partial) {
      this.sending = true;
      this.awaitFinal(SEND_TIMEOUT_MS);
    } else if (this.held) {
      this.takeTurn("");
    }
  }

  private fail(caption: string): void {
    if (this.over) return;
    this.stop();
    this.opts.view.onEnd(caption);
  }

  private setState(state: CallState): void {
    clearTimeout(this.stateTimer);
    this.state = state;
    this.opts.view.setCallState(state);
  }

  // ── Listening ──────────────────────────────────────────────────────────────

  /**
   * The persona has the floor: with voice interruptions off, nothing said now
   * counts. The greeting has it before it is audible too, because no words of
   * the visitor's are waiting for it.
   */
  private hasFloor(): boolean {
    const { reply } = this;
    if (!reply || this.opts.settings().voiceBargeIn) return false;
    return reply.audible || !this.userTurn;
  }

  private readonly onMicChunk = (chunk: Float32Array) => {
    const { muted } = this.opts.settings();
    this.inputLevel = muted ? 0 : calculateRms(chunk);
    const deaf = muted || this.sending || this.hasFloor();
    this.stt?.send(deaf ? new Float32Array(chunk.length) : chunk);
  };

  private async openTranscriber(): Promise<void> {
    const stt = new GatewayTranscriber();
    this.stt = stt;
    const openedAt = performance.now();
    try {
      await stt.open(this.opts.models.stt, this.opts.lang, {
        onPartial: this.onPartial,
        onFinal: this.onFinal,
        onClose: (message) => this.reopenTranscriber(performance.now() - openedAt, message),
      });
    } catch (err) {
      this.fail(tokenFailureCaption(err));
    }
  }

  /** Sessions end by themselves too: after an hour, or minutes without speech. */
  private reopenTranscriber(livedMs: number, message?: string): void {
    if (this.over) return;
    this.late.clear();
    if (livedMs >= STT_HEALTHY_MS) this.sttRetries = 0;
    if (this.sttRetries++ >= MAX_STT_RECONNECTS) {
      this.fail(message ? `— ${message} —` : "— connection error —");
      return;
    }
    this.retryTimer = setTimeout(() => void this.openTranscriber(), STT_RECONNECT_DELAY_MS);
  }

  private awaitFinal(ms: number): void {
    clearTimeout(this.finalTimer);
    this.finalTimer = setTimeout(() => {
      this.late.take(this.rawPartial);
      this.endUtterance(this.partial);
    }, ms);
  }

  private readonly onPartial = (raw: string) => {
    const text = this.late.fresh(raw.trim());
    if (this.over || !text) return;
    // Said before the reply began.
    if (this.hasFloor()) return;
    if (this.reply?.audible) {
      this.cutReply();
    } else if (this.reply && this.userTurn) {
      // More of the same turn: don't start answering over it.
      this.dropReply();
    }
    this.partial = text;
    this.rawPartial = raw.trim();
    this.opts.view.setCaption(this.history.join(this.held, text));
    if (!this.sending) this.awaitFinal(FINAL_TIMEOUT_MS);
  };

  private readonly onFinal = (raw: string) => {
    if (this.over) return;
    const late = this.late.pending;
    const text = this.late.fresh(raw.trim());
    this.late.clear();
    // Answered already. Anything said since has a partial of its own.
    if (late && !text) return;
    this.endUtterance(text);
  };

  private endUtterance(text: string): void {
    clearTimeout(this.finalTimer);
    this.partial = "";
    this.rawPartial = "";
    // As in onPartial: said before the reply began, so it must neither cut it off
    // nor wait for Send.
    if (this.hasFloor()) return;
    if (this.opts.settings().pushToTalk && !this.sending) {
      if (!text) return;
      this.held = this.history.join(this.held, text);
      this.opts.view.setCaption(this.held);
      return;
    }
    this.takeTurn(text);
  }

  /** The visitor's turn is over: answer it, with anything held for Send. */
  private takeTurn(last: string): void {
    this.sending = false;
    const text = this.history.join(this.held, last);
    this.held = "";
    if (!text) {
      // Words taken back from the model, with nothing after them.
      if (this.userTurn && !this.reply) void this.answer();
      return;
    }
    if (this.reply?.audible) this.cutReply();
    else this.dropReply();
    this.history.user(text);
    this.userTurn = this.userTurn
      ? { id: this.userTurn.id, text: this.history.join(this.userTurn.text, text) }
      : { id: this.nextTurnId(), text };
    this.opts.view.putTurn({ ...this.userTurn, who: "user" });
    this.opts.view.setCaption(this.userTurn.text);
    void this.answer();
  }

  private nextTurnId(): string {
    return `c${this.turnSeq++}`;
  }

  // ── Answering ──────────────────────────────────────────────────────────────

  private async answer(): Promise<void> {
    const reply: Reply = {
      id: this.nextTurnId(),
      abort: new AbortController(),
      text: "",
      clauses: [],
      spoken: "",
      audible: false,
    };
    this.reply = reply;
    const { signal } = reply.abort;
    let failure: string | null = null;
    let spoken: Promise<unknown> = Promise.resolve();

    const speak = (clause: string) => {
      const item = String(reply.clauses.push(clause) - 1);
      // Fetched right away, played in order.
      const audio = this.fetchSpeech(clause, signal);
      audio.catch(() => {}); // handled below, once its turn comes
      spoken = spoken.then(async () => {
        try {
          const samples = await audio;
          if (signal.aborted) return;
          reply.audible = true;
          reply.spoken = this.history.join(reply.spoken, clause);
          this.playback.enqueue(samples, item);
          this.setState("speaking");
        } catch (err) {
          if (signal.aborted) return;
          if (err instanceof SignInExpiredError) this.fail(SIGN_IN_EXPIRED_CAPTION);
          else failure = "— speech synthesis failed —";
        }
      });
    };

    try {
      let rest = "";
      for await (const event of readLlmStream(await this.askModel(signal))) {
        if (signal.aborted) return;
        if (event.type === "searching") {
          this.opts.view.setCaption("searching the web…");
          continue;
        }
        reply.text += event.text;
        rest += event.text;
        this.showReply(reply, true);
        for (let cut = nextClause(rest); cut; cut = nextClause(rest)) {
          if (cut[0]) speak(cut[0]);
          rest = cut[1];
        }
      }
      if (rest.trim()) speak(rest.trim());
    } catch (err) {
      if (signal.aborted) return;
      if (err instanceof SignInExpiredError) {
        this.fail(SIGN_IN_EXPIRED_CAPTION);
        return;
      }
      failure = "— LM error —";
    }
    await spoken;
    if (signal.aborted) return;
    this.playback.whenDrained(() => this.finishReply(reply, reply.spoken, failure));
  }

  private async askModel(signal: AbortSignal): Promise<ReadableStream<Uint8Array>> {
    const { agent, lang } = this.opts;
    const res = await apiFetch("/api/llm", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        backend: agent.lmBackend,
        model: agent.lmModel,
        messages: [{ role: "system", content: agent.instructions }, ...this.history.messages],
        maxTokens: agent.maxTokens,
        temperature: agent.temperature,
        webSearch: this.opts.settings().webSearch,
        lang,
      }),
      signal,
    });
    if (!res.ok || !res.body) throw new Error(`llm ${res.status}`);
    return res.body;
  }

  private async fetchSpeech(text: string, signal: AbortSignal): Promise<Float32Array> {
    const { personaId, lang, models } = this.opts;
    const res = await apiFetch("/api/gateway/speech", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ text, model: models.tts.id, personaId, lang }),
      signal,
    });
    if (!res.ok) throw new Error(`speech ${res.status}`);
    // Decoding also resamples to the context's rate.
    const audio = await this.ctx.decodeAudioData(await res.arrayBuffer());
    return audio.getChannelData(0);
  }

  private showReply(reply: Reply, live: boolean): void {
    this.opts.view.setCaption(reply.text);
    this.opts.view.putTurn({ id: reply.id, who: "agent", text: reply.text, live });
  }

  /** The reply is over, and `heard` is the part of it that was spoken. */
  private finishReply(reply: Reply, heard: string, failure: string | null = null): void {
    this.reply = null;
    this.userTurn = null;
    reply.text = heard;
    this.history.assistant(heard);
    if (heard) this.showReply(reply, false);
    else this.opts.view.dropTurn(reply.id);
    this.setState("listening");
    if (failure) this.opts.view.setCaption(failure);
    else if (!heard) this.opts.view.setCaption("listening…");
  }

  /** Stop a reply being spoken. The model remembers only what was heard of it. */
  private cutReply(): void {
    const { reply } = this;
    if (!reply) return;
    reply.abort.abort();
    const heard = this.playback
      .stop()
      .filter(({ heardMs }) => heardMs > 0)
      .map(({ item }) => reply.clauses[Number(item)])
      .reduce((text, clause) => this.history.join(text, clause), "");
    this.finishReply(reply, heard);
    this.setState("interrupted");
    // Still able to listen: only the display waits.
    this.stateTimer = setTimeout(() => this.setState("listening"), INTERRUPTED_MS);
  }

  /** Discard a reply nobody has heard yet; its question stays unanswered. */
  private dropReply(): void {
    if (!this.reply) return;
    this.reply.abort.abort();
    this.opts.view.dropTurn(this.reply.id);
    this.reply = null;
  }
}
