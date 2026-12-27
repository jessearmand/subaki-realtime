"use client";

import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { NO_TURN_TIMES, stampTurns, startsCall, type TurnTimes } from "./call-clock";
import { isLive, type CallState, type SessionTurn } from "./types";

/**
 * The call's clock: whole seconds since CALL (0 between calls), and the turns
 * with the time each first appeared. Both read one start time, so a turn's time
 * always matches the clock in the call header.
 */
export function useCallClock(
  callState: CallState,
  turns: SessionTurn[],
): { elapsed: number; turns: SessionTurn[] } {
  const [elapsed, setElapsed] = useState(0);
  const [times, setTimes] = useState<TurnTimes>(NO_TURN_TIMES);
  const startedAtRef = useRef(0);
  const prevStateRef = useRef<CallState>("idle");

  // Declared before the stamping effect, so a call's first turn sees its start.
  useLayoutEffect(() => {
    const prev = prevStateRef.current;
    prevStateRef.current = callState;
    if (!startsCall(prev, callState)) return;
    startedAtRef.current = performance.now();
    setElapsed(0);
  }, [callState]);

  // Before paint, so a new turn never shows without its time. The clock is read
  // outside the updater, which must stay pure (StrictMode runs it twice).
  useLayoutEffect(() => {
    const now = secondsSince(startedAtRef.current);
    setTimes((prev) => stampTurns(prev, turns, now));
  }, [turns]);

  // Keyed on live or not, never on the state itself: restarting the interval at
  // every listening/speaking change would lose part of a second each time.
  const live = isLive(callState);
  useEffect(() => {
    if (!live) {
      setElapsed(0);
      return;
    }
    const timer = setInterval(() => setElapsed(secondsSince(startedAtRef.current)), 1000);
    return () => clearInterval(timer);
  }, [live]);

  const timed = useMemo(
    () => turns.map((turn) => ({ ...turn, at: times[turn.id] })),
    [turns, times],
  );
  return { elapsed, turns: timed };
}

function secondsSince(start: number): number {
  return Math.floor((performance.now() - start) / 1000);
}
