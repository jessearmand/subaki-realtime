"use client";

// Realtime voice through the Vercel AI Gateway, over a direct browser→gateway
// WebSocket. A single-use token comes from /api/gateway/token; the events are
// the gateway's normalized ones (gateway-protocol.ts); the model is an
// ElevenLabs speech-to-speech model (config/realtime-models.json).
//
// Three things differ from the xAI engine this resembles:
//   - The gateway says nothing until the client has sent its first event, so
//     the session is configured on `open`, not on `session-created`.
//   - The start of a reply arrives at about the pace it plays, so playback
//     needs the jitter buffer of ScheduledPlaybackQueue.
//   - The model answers a tool result by itself: no `response-create` after it.
//
// Same surface as the other engine hooks. Called unconditionally (rules of
// hooks); inert until start().

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { apiFetch, requestFailureCaption } from "@/lib/auth/api-fetch";
import type { Persona } from "@/lib/data";
import { runWebSearch } from "@/lib/firecrawl/client";
import { SEARCH_UNAVAILABLE, WEB_SEARCH_TOOL_NAME } from "@/lib/firecrawl/config";
import type { Lang } from "@/lib/lang";
import { gatewaySessionConfig, resolveGatewayAgent } from "./gateway-agent";
import {
  GATEWAY_SAMPLE_RATE,
  gatewayProtocols,
  gatewayRealtimeUrl,
  parseGatewayEvent,
  withoutDeliveryTags,
  type GatewayServerEvent,
} from "./gateway-protocol";
import { createMicCapture, micFailureCaption, type MicCapture } from "./mic-capture";
import { ScheduledPlaybackQueue } from "./scheduled-playback";
import { readAnalyserBands, type ReadBands } from "./spectrum";
import type { CallState, SessionTurn } from "./types";
import {
  base64Pcm16ToFloat32,
  calculateRms,
  EarlyAudioBuffer,
  float32ToPcm16Base64,
} from "./xai-audio";

const CHUNK_SAMPLES = GATEWAY_SAMPLE_RATE / 10; // 100 ms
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
  /** The opening line is over (or was cut off), and web search is on offer. */
  greeted: boolean;
  ws?: WebSocket;
  stream?: MediaStream;
  capture?: MicCapture;
  connectTimer?: ReturnType<typeof setTimeout>;
  interruptTimer?: ReturnType<typeof setTimeout>;
  /** The newest reply, and whether the model is still producing it. */
  reply?: string;
  generating: boolean;
  /** The reply cut off last: what is still in flight of it must not play. */
  cutReply?: string;
  agentTurn?: { id: string; raw: string };
}

/** The token route answered, with a reason worth showing. */
class TokenError extends Error {}

async function mintToken(): Promise<string> {
  const res = await apiFetch("/api/gateway/token", { method: "POST" });
  const data = (await res.json()) as { token?: string; error?: string };
  if (!res.ok || !data.token) throw new TokenError(data.error ?? "token error");
  return data.token;
}

function release(call: Call): void {
  clearTimeout(call.connectTimer);
  clearTimeout(call.interruptTimer);
  call.capture?.stop();
  call.stream?.getTracks().forEach((track) => track.stop());
  call.playback.stop();
  call.ws?.close();
  void call.ctx.close();
}

function send(call: Call, event: object): void {
  if (call.ws?.readyState === WebSocket.OPEN) call.ws.send(JSON.stringify(event));
}

/** Stop the reply, and tell the model how much of it was heard. */
function cutReply(call: Call): void {
  call.cutReply = call.reply;
  for (const { item, heardMs } of call.playback.stop()) {
    send(call, {
      type: "conversation-item-truncate",
      itemId: item,
      contentIndex: 0,
      audioEndMs: heardMs,
    });
  }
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
    const turn = call.agentTurn ?? { id: `g${turnSeqRef.current++}`, raw: "" };
    turn.raw += delta;
    call.agentTurn = turn;
    const { id } = turn;
    const text = withoutDeliveryTags(turn.raw);
    if (!text) return;
    setCaption(text);
    setTurns((prev) =>
      prev.some((t) => t.id === id)
        ? prev.map((t) => (t.id === id ? { ...t, text } : t))
        : [...prev, { id, who: "agent", text, live: true }],
    );
  }, []);

  const pushUser = useCallback((transcript: string) => {
    const text = transcript.trim();
    if (!text) return;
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
      greeted: false,
      generating: false,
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

    // The mic opens alongside the connection, so the first words aren't lost.
    const openMic = async () => {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          channelCount: 1,
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
        },
      });
      if (over()) {
        stream.getTracks().forEach((track) => track.stop());
        return;
      }
      call.stream = stream;
      if (ctx.state === "suspended") await ctx.resume();
      const capture = await createMicCapture(ctx, stream, CHUNK_SAMPLES, (chunk) => {
        const muted = mutedRef.current;
        inputRmsRef.current = muted ? 0 : calculateRms(chunk);
        // Muted is silence, not a stopped stream: the model needs to hear the
        // pause that ends a turn, and the gateway closes a session gone quiet.
        const audio = float32ToPcm16Base64(muted ? new Float32Array(chunk.length) : chunk);
        if (call.ready) send(call, { type: "input-audio-append", audio });
        else call.early.push(audio);
      });
      if (over()) capture.stop();
      else call.capture = capture;
    };

    const configure = (webSearch: boolean) =>
      send(call, { type: "session-update", config: gatewaySessionConfig(agent, webSearch) });

    const greet = () => {
      send(call, {
        type: "conversation-item-create",
        item: { type: "text-message", role: "user", text: agent.firstMessage },
      });
      send(call, { type: "response-create" });
    };

    const answerToolCall = async ({ callId, name, arguments: args }: GatewayServerEvent) => {
      let output = SEARCH_UNAVAILABLE;
      if (name === WEB_SEARCH_TOOL_NAME) {
        setCaption("searching the web…");
        output = await runWebSearch(args, selection.lang);
      }
      if (over()) return;
      send(call, {
        type: "conversation-item-create",
        item: { type: "function-call-output", callId, name, output },
      });
    };

    const onEvent = (event: GatewayServerEvent) => {
      const wasCut = !!event.responseId && event.responseId === call.cutReply;
      switch (event.type) {
        case "session-updated":
          if (call.ready) break;
          call.ready = true;
          clearTimeout(call.connectTimer);
          for (const audio of call.early.drain()) send(call, { type: "input-audio-append", audio });
          setCallState("listening");
          setCaption("listening…");
          greet();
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
        case "function-call-arguments-done":
          if (!wasCut) void answerToolCall(event);
          break;
        case "response-done":
          // The end of a reply that was cut off can arrive after the next began.
          if (event.responseId !== call.reply) break;
          call.generating = false;
          finishAgentTurn(call);
          if (!call.greeted) {
            call.greeted = true;
            if (selection.webSearch) configure(true);
          }
          // The voice is still playing what was sent ahead of it.
          call.playback.whenDrained(() =>
            setCallState((s) => (s === "speaking" ? "listening" : s)),
          );
          break;
        case "speech-started":
          // Barge-in. The model cancels a reply it is still producing by itself.
          if (!call.generating && !call.playback.isPlaying) break;
          cutReply(call);
          finishAgentTurn(call);
          showInterrupted(call);
          break;
        case "input-transcription-completed":
          pushUser(event.transcript ?? "");
          break;
        case "error": {
          const message = `— ${event.message ?? "AI Gateway error"} —`;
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
        token = await mintToken();
      } catch (err) {
        fail(
          err instanceof TokenError
            ? `— ${err.message} —`
            : requestFailureCaption(err, "— could not reach token endpoint —"),
        );
        return;
      }
      if (over()) return;
      const ws = new WebSocket(gatewayRealtimeUrl(agent.model), gatewayProtocols(token));
      call.ws = ws;
      ws.onopen = () => configure(false);
      ws.onmessage = ({ data }) => {
        const event = over() ? null : parseGatewayEvent(data);
        if (event) onEvent(event);
      };
      ws.onerror = () => fail("— connection error —");
      ws.onclose = () => fail(call.ready ? "— call ended —" : "— connection error —");
    };

    openMic().catch((err: unknown) => fail(micFailureCaption(err)));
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
