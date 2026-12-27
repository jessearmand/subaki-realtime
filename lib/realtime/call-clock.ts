// When a call started, and how far into it each transcript turn appeared.

import { isLive, type CallState, type SessionTurn } from "./types";

/** Seconds into the call at which each turn first appeared, by turn id. */
export type TurnTimes = Readonly<Record<string, number>>;

export const NO_TURN_TIMES: TurnTimes = {};

/**
 * Whether going from `prev` to `next` starts a new call. A restart can go
 * straight from a live state back to "connecting", without "ended" between.
 */
export function startsCall(prev: CallState, next: CallState): boolean {
  if (!isLive(next)) return false;
  return !isLive(prev) || (next === "connecting" && prev !== "connecting");
}

/**
 * Times for the turns on show: known turns keep theirs, new ones get `now`, and
 * turns no longer shown are dropped, because the next call reuses their ids. A
 * turn from an earlier call gets none. Returns `prev` itself when nothing changed.
 */
export function stampTurns(prev: TurnTimes, turns: readonly SessionTurn[], now: number): TurnTimes {
  const next: Record<string, number> = {};
  for (const turn of turns) {
    if (!turn.prior) next[turn.id] = prev[turn.id] ?? now;
  }
  const ids = Object.keys(next);
  const same = ids.length === Object.keys(prev).length && ids.every((id) => id in prev);
  return same ? prev : next;
}
