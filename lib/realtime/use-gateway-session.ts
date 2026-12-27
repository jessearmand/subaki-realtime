"use client";

// Realtime voice through the Vercel AI Gateway, over a direct browser→gateway
// WebSocket. A single-use token comes from /api/gateway/token; the events are
// the gateway's normalized ones (gateway-protocol.ts); the model is Meta's Muse
// (config/realtime-models.json).
//
// What differs from the xAI engine this resembles:
//   - The first event must be the `session-update`, and Muse closes the session
//     on a second one. So language and web search are fixed when a call starts.
//   - There are no conversation items to create. `context-append` tells the
//     model something, and `response-create` makes it speak.
//   - Muse takes no tools. It delegates a question to the client without saying
//     what to look up, so the visitor's own words are the search query.
//   - Replies arrive at the pace they play, so playback needs the jitter buffer
//     of ScheduledPlaybackQueue, and the model knows how much was heard.
//
// Same surface as the other engine hooks. Called unconditionally (rules of
// hooks); inert until start().

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { Persona } from "@/lib/data";
import { runWebSearch } from "@/lib/firecrawl/client";
import type { Lang } from "@/lib/lang";
import { gatewaySessionConfig, resolveGatewayAgent } from "./gateway-agent";
import { openGatewayMic } from "./gateway-mic";
import {
  GATEWAY_SAMPLE_RATE,
  gatewayErrorMessage,
  gatewayProtocols,
  gatewayRealtimeUrl,
  parseGatewayEvent,
  splitContext,
  type GatewayServerEvent,
} from "./gateway-protocol";
import { mintGatewayToken, tokenFailureCaption } from "./gateway-token";
import { micFailureCaption } from "./mic-capture";
import { ScheduledPlaybackQueue } from "./scheduled-playback";
import { readAnalyserBands, type ReadBands } from "./spectrum";
import type { CallState, SessionTurn } from "./types";
import {
  base64Pcm16ToFloat32,
  calculateRms,
  EarlyAudioBuffer,
  float32ToPcm16Base64,
} from "./xai-audio";

const VOL_GAIN = 3.5;
/** A session the gateway hasn't confirmed by now isn't coming. */
const CONNECT_TIMEOUT_MS = 20_000;
const INTERRUPTED_MS = 600;

export interface GatewaySession {
  callState: CallState;
  turns: SessionTurn[];
  caption: string;
  start: () => void;
  stop: () => void;
  interrupt: () => void;
  setMuted: (muted: boolean) => void;
  getInputVolume: () => number;
  getOutputVolume: () => number;
  readOutputBands: ReadBands;
}

/** What one call holds open. Each start() makes its own, so a late callback can tell. */
interface Call {
  ctx: AudioContext;
  playback: ScheduledPlaybackQueue;
  /** Mic audio from before the session is confirmed. */
  early: EarlyAudioBuffer;
  ready: boolean;
  ws?: WebSocket;
  closeMic?: (() => void) | null;
  connectTimer?: ReturnType<typeof setTimeout>;
  interruptTimer?: ReturnType<typeof setTimeout>;
  /** The newest reply, and whether the model is still producing it. */
  reply?: string;
  generating: boolean;
  /** The reply cut off last: what is still in flight of it must not play. */
  cutReply?: string;
  agentTurn?: { id: string; text: string };
  /** What the visitor said last: the query, if the model delegates a search. */
  lastUserText: string;
}

function release(call: Call): void {
  clearTimeout(call.connectTimer);
  clearTimeout(call.interruptTimer);
  call.closeMic?.();
  call.playback.stop();
  call.ws?.close();
  void call.ctx.close();
}

function send(call: Call, event: object): void {
  if (call.ws?.readyState === WebSocket.OPEN) call.ws.send(JSON.stringify(event));
}

/** Tell the model something the visitor doesn't hear, and have it speak. */
function prompt(call: Call, content: string, delegationId: string | null = null): void {
  const parts = splitContext(content);
  const last = parts.pop();
  for (const part of parts) {
    send(call, { type: "context-append", content: part, delegationId: null });
  }
  // A delegation takes one answer, so only the last part is sent as that.
  send(call, { type: "context-append", content: last, delegationId });
  send(call, { type: "response-create" });
}

function cutReply(call: Call): void {
  call.cutReply = call.reply;
  call.playback.stop();
}

export function useGatewaySession(
  active: boolean,
  persona?: Persona,
  lang: Lang = "en",
  /** The search.web tool, run by our Firecrawl route. Read when a call starts. */
  webSearch: boolean = true,
): GatewaySession {
  const [callState, setCallState] = useState<CallState>("idle");
  const [turns, setTurns] = useState<SessionTurn[]>([]);
  const [caption, setCaption] = useState("press CALL to begin");

  const callRef = useRef<Call | null>(null);
  const mutedRef = useRef(false);
  const inputRmsRef = useRef(0);
  const turnSeqRef = useRef(0);
  const stateRef = useRef<CallState>("idle");
  stateRef.current = callState;
  // Read at start(), so a restart sees the current selection.
  const selectionRef = useRef({ persona, lang, webSearch });
  selectionRef.current = { persona, lang, webSearch };

  const end = useCallback((message: string) => {
    const call = callRef.current;
    callRef.current = null;
    if (call) release(call);
    inputRmsRef.current = 0;
    setCallState("ended");
    setCaption(message);
  }, []);

  const showInterrupted = useCallback((call: Call) => {
    setCallState("interrupted");
    clearTimeout(call.interruptTimer);
    call.interruptTimer = setTimeout(
      () => setCallState((s) => (s === "interrupted" ? "listening" : s)),
      INTERRUPTED_MS,
    );
  }, []);

  // The setTurns updaters stay pure: React StrictMode runs them twice.
  const finishAgentTurn = useCallback((call: Call) => {
    const id = call.agentTurn?.id;
    call.agentTurn = undefined;
    if (id) setTurns((prev) => prev.map((t) => (t.id === id ? { ...t, live: false } : t)));
  }, []);

  const pushAgentDelta = useCallback((call: Call, delta: string) => {
    const turn = call.agentTurn ?? { id: `g${turnSeqRef.current++}`, text: "" };
    turn.text += delta;
    call.agentTurn = turn;
    const { id, text } = turn;
    setCaption(text);
    setTurns((prev) =>
      prev.some((t) => t.id === id)
        ? prev.map((t) => (t.id === id ? { ...t, text } : t))
        : [...prev, { id, who: "agent", text, live: true }],
    );
  }, []);

  const pushUser = useCallback((call: Call, transcript: string) => {
    const text = transcript.trim();
    if (!text) return;
    call.lastUserText = text;
    const id = `g${turnSeqRef.current++}`;
    setTurns((prev) => [...prev, { id, who: "user", text }]);
    setCaption(text);
  }, []);

  const start = useCallback(() => {
    if (stateRef.current !== "idle" && stateRef.current !== "ended") return;
    const selection = selectionRef.current;
    const agent = resolveGatewayAgent(selection.persona?.id, selection.lang);

    const ctx = new AudioContext({ sampleRate: GATEWAY_SAMPLE_RATE });
    const call: Call = {
      ctx,
      playback: new ScheduledPlaybackQueue(ctx),
      early: new EarlyAudioBuffer(),
      ready: false,
      generating: false,
      lastUserText: "",
    };
    callRef.current = call;
    // True once this call was hung up, failed, or replaced by a newer start().
    const over = () => callRef.current !== call;
    const fail = (message: string) => {
      if (!over()) end(message);
    };

    setTurns([]);
    setCallState("connecting");
    setCaption("establishing session…");
    call.connectTimer = setTimeout(() => fail("— connection error —"), CONNECT_TIMEOUT_MS);

    const onMicChunk = (chunk: Float32Array) => {
      const muted = mutedRef.current;
      inputRmsRef.current = muted ? 0 : calculateRms(chunk);
      // Muted is silence, not a stopped stream: the model needs to hear the
      // pause that ends a turn, and it closes a session gone quiet.
      const audio = float32ToPcm16Base64(muted ? new Float32Array(chunk.length) : chunk);
      if (call.ready) send(call, { type: "input-audio-append", audio });
      else call.early.push(audio);
    };

    const answerDelegation = async (delegationId: string) => {
      setCaption("searching the web…");
      const output = await runWebSearch({ query: call.lastUserText }, selection.lang);
      if (!over()) prompt(call, output, delegationId);
    };

    const onEvent = (event: GatewayServerEvent) => {
      const wasCut = !!event.responseId && event.responseId === call.cutReply;
      switch (event.type) {
        case "session-created":
          if (call.ready) break;
          call.ready = true;
          clearTimeout(call.connectTimer);
          for (const audio of call.early.drain()) send(call, { type: "input-audio-append", audio });
          setCallState("listening");
          setCaption("listening…");
          prompt(call, agent.firstMessage);
          break;
        case "response-created":
          call.reply = event.responseId;
          call.generating = true;
          break;
        case "audio-delta":
          if (!event.delta || wasCut) break;
          call.playback.enqueue(base64Pcm16ToFloat32(event.delta), event.itemId);
          setCallState("speaking");
          break;
        case "audio-transcript-delta":
          if (event.delta && !wasCut) pushAgentDelta(call, event.delta);
          break;
        case "delegation-created":
          if (event.delegationId) void answerDelegation(event.delegationId);
          break;
        case "response-done":
          // The end of a reply that was cut off can arrive after the next began.
          if (event.responseId !== call.reply) break;
          call.generating = false;
          // Barge-in. The model stops its reply by itself, and says so first.
          if (event.status === "cancelled" && call.cutReply !== call.reply) {
            cutReply(call);
            showInterrupted(call);
          }
          finishAgentTurn(call);
          // The voice is still playing what was sent ahead of it.
          call.playback.whenDrained(() =>
            setCallState((s) => (s === "speaking" ? "listening" : s)),
          );
          break;
        case "speech-started":
          // Barge-in on the tail of a reply that had already been sent in full.
          if (!call.generating && !call.playback.isPlaying) break;
          cutReply(call);
          finishAgentTurn(call);
          showInterrupted(call);
          break;
        case "input-transcription-completed":
          pushUser(call, event.transcript ?? "");
          break;
        case "error": {
          const message = `— ${gatewayErrorMessage(event)} —`;
          // Refused before it began (an unknown voice, say), the call would
          // otherwise wait on "establishing session…". Later errors aren't fatal.
          if (call.ready) setCaption(message);
          else fail(message);
          break;
        }
      }
    };

    const connect = async () => {
      let token: string;
      try {
        token = await mintGatewayToken();
      } catch (err) {
        fail(tokenFailureCaption(err));
        return;
      }
      if (over()) return;
      const ws = new WebSocket(
        gatewayRealtimeUrl(agent.model),
        gatewayProtocols("realtime", token),
      );
      call.ws = ws;
      ws.onopen = () =>
        send(call, {
          type: "session-update",
          config: gatewaySessionConfig(agent, selection.webSearch),
        });
      ws.onmessage = ({ data }) => {
        const event = over() ? null : parseGatewayEvent(data);
        if (event) onEvent(event);
      };
      ws.onerror = () => fail("— connection error —");
      ws.onclose = () => fail(call.ready ? "— call ended —" : "— connection error —");
    };

    // The mic opens alongside the connection, so the first words aren't lost.
    openGatewayMic(ctx, over, onMicChunk)
      .then((close) => (call.closeMic = close))
      .catch((err: unknown) => fail(micFailureCaption(err)));
    void connect();
  }, [end, finishAgentTurn, pushAgentDelta, pushUser, showInterrupted]);

  const stop = useCallback(() => end("— call ended —"), [end]);

  const interrupt = useCallback(() => {
    const call = callRef.current;
    if (!call || stateRef.current !== "speaking") return;
    if (call.generating) send(call, { type: "response-cancel" });
    cutReply(call);
    finishAgentTurn(call);
    showInterrupted(call);
  }, [finishAgentTurn, showInterrupted]);

  const setMuted = useCallback((muted: boolean) => {
    mutedRef.current = muted;
    if (muted) inputRmsRef.current = 0;
  }, []);

  const getInputVolume = useCallback(() => Math.min(1, inputRmsRef.current * VOL_GAIN), []);
  const getOutputVolume = useCallback(
    () => Math.min(1, (callRef.current?.playback.level ?? 0) * VOL_GAIN),
    [],
  );
  const readOutputBands = useCallback<ReadBands>(
    (out) => readAnalyserBands(callRef.current?.playback.analyser ?? null, out),
    [],
  );

  // Hang up and reset when the visitor moves to another provider.
  useEffect(() => {
    if (active || stateRef.current === "idle") return;
    end("press CALL to begin");
    setCallState("idle");
    setTurns([]);
  }, [active, end]);

  useEffect(
    () => () => {
      const call = callRef.current;
      callRef.current = null;
      if (call) release(call);
    },
    [],
  );

  return useMemo<GatewaySession>(
    () => ({
      callState,
      turns,
      caption,
      start,
      stop,
      interrupt,
      setMuted,
      getInputVolume,
      getOutputVolume,
      readOutputBands,
    }),
    [
      callState,
      turns,
      caption,
      start,
      stop,
      interrupt,
      setMuted,
      getInputVolume,
      getOutputVolume,
      readOutputBands,
    ],
  );
}
