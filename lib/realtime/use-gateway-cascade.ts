"use client";

// The VERCEL CASCADE row as an engine hook: React state around one
// GatewayCascadeCall per CALL. Same surface as the other engine hooks. Called
// unconditionally (rules of hooks); inert until start().

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { Persona } from "@/lib/data";
import type { Lang } from "@/lib/lang";
import { resolveCascadeAgent } from "./cascade-agent";
import { GatewayCascadeCall } from "./gateway-cascade-call";
import { resolveGatewayCascade, type GatewayPicks } from "./gateway-cascade-config";
import { localizeAgent } from "./japanese";
import { readAnalyserBands, type ReadBands } from "./spectrum";
import type { CallState, SessionTurn } from "./types";

const VOL_GAIN = 3.5;

export interface GatewayCascadeOptions {
  lang: Lang;
  /** The visitor's model choices, read when a call starts. */
  picks: GatewayPicks;
  voiceBargeIn: boolean;
  pushToTalk: boolean;
  webSearch: boolean;
}

/** The persona's prompt, in the session language and knowing today's date. */
function callAgent(personaId: string | undefined, lang: Lang, lmId: string) {
  const agent = localizeAgent(resolveCascadeAgent(personaId, lmId), personaId, lang);
  // Without it, models search for the news of the year they were trained in.
  const today = new Date().toLocaleDateString("en-CA"); // YYYY-MM-DD
  return { ...agent, instructions: `${agent.instructions}\n\nToday's date is ${today}.` };
}

export function useGatewayCascade(
  active: boolean,
  persona: Persona | undefined,
  options: GatewayCascadeOptions,
) {
  const [callState, setCallState] = useState<CallState>("idle");
  const [turns, setTurns] = useState<SessionTurn[]>([]);
  const [caption, setCaption] = useState("press CALL to begin");

  const callRef = useRef<GatewayCascadeCall | null>(null);
  const mutedRef = useRef(false);
  // Read at start() and during the call, so neither sees a stale render.
  const latestRef = useRef({ persona, options });
  latestRef.current = { persona, options };

  const end = useCallback((message: string) => {
    callRef.current?.stop();
    callRef.current = null;
    setCallState("ended");
    setCaption(message);
  }, []);

  const start = useCallback(() => {
    if (callRef.current) return;
    const { persona: who, options: chosen } = latestRef.current;
    const models = resolveGatewayCascade(chosen.picks, chosen.lang);
    const call = new GatewayCascadeCall({
      personaId: who?.id,
      lang: chosen.lang,
      agent: callAgent(who?.id, chosen.lang, models.lm.id),
      models,
      settings: () => ({ ...latestRef.current.options, muted: mutedRef.current }),
      view: {
        setCallState,
        setCaption,
        // The updaters stay pure: React StrictMode runs them twice.
        putTurn: (turn) =>
          setTurns((prev) =>
            prev.some((t) => t.id === turn.id)
              ? prev.map((t) => (t.id === turn.id ? turn : t))
              : [...prev, turn],
          ),
        dropTurn: (id) => setTurns((prev) => prev.filter((t) => t.id !== id)),
        onEnd: end,
      },
    });
    callRef.current = call;
    setTurns([]);
    setCallState("connecting");
    setCaption("establishing session…");
    call.start();
  }, [end]);

  const stop = useCallback(() => end("— call ended —"), [end]);
  const interrupt = useCallback(() => callRef.current?.interrupt(), []);
  const sendTurn = useCallback(() => callRef.current?.sendTurn(), []);
  const setMuted = useCallback((muted: boolean) => {
    mutedRef.current = muted;
  }, []);

  const getInputVolume = useCallback(
    () => Math.min(1, (callRef.current?.inputLevel ?? 0) * VOL_GAIN),
    [],
  );
  const getOutputVolume = useCallback(
    () => Math.min(1, (callRef.current?.outputLevel ?? 0) * VOL_GAIN),
    [],
  );
  const readOutputBands = useCallback<ReadBands>(
    (out) => readAnalyserBands(callRef.current?.analyser ?? null, out),
    [],
  );

  // Hang up and reset when the visitor moves to another provider.
  useEffect(() => {
    if (active) return;
    callRef.current?.stop();
    callRef.current = null;
    setCallState("idle");
    setTurns([]);
    setCaption("press CALL to begin");
  }, [active]);

  useEffect(
    () => () => {
      callRef.current?.stop();
      callRef.current = null;
    },
    [],
  );

  const sendTurnEnabled = callState === "listening";
  return useMemo(
    () => ({
      callState,
      turns,
      caption,
      start,
      stop,
      interrupt,
      sendTurn,
      sendTurnEnabled,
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
      sendTurn,
      sendTurnEnabled,
      setMuted,
      getInputVolume,
      getOutputVolume,
      readOutputBands,
    ],
  );
}
