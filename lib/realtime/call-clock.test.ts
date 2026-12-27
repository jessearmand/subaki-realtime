import { describe, expect, test } from "bun:test";
import { NO_TURN_TIMES, stampTurns, startsCall } from "./call-clock";
import type { SessionTurn } from "./types";

const turn = (id: string, prior?: boolean): SessionTurn => ({ id, who: "agent", text: id, prior });

describe("startsCall", () => {
  test("CALL from idle or after a call", () => {
    expect(startsCall("idle", "connecting")).toBe(true);
    expect(startsCall("ended", "connecting")).toBe(true);
  });
  test("a restart that never showed ended", () => {
    expect(startsCall("speaking", "connecting")).toBe(true);
  });
  test("not while a call goes on, or when it ends", () => {
    expect(startsCall("connecting", "connecting")).toBe(false);
    expect(startsCall("connecting", "listening")).toBe(false);
    expect(startsCall("listening", "speaking")).toBe(false);
    expect(startsCall("speaking", "ended")).toBe(false);
  });
});

describe("stampTurns", () => {
  test("a turn keeps the time it first appeared", () => {
    const first = stampTurns(NO_TURN_TIMES, [turn("a")], 3);
    expect(stampTurns(first, [turn("a"), turn("b")], 9)).toEqual({ a: 3, b: 9 });
  });
  test("streaming text into known turns changes nothing", () => {
    const first = stampTurns(NO_TURN_TIMES, [turn("a")], 0);
    expect(stampTurns(first, [{ ...turn("a"), text: "longer" }], 5)).toBe(first);
  });
  test("an id reused by the next call gets a new time", () => {
    const first = stampTurns(NO_TURN_TIMES, [turn("a")], 40);
    const cleared = stampTurns(first, [], 0);
    expect(stampTurns(cleared, [turn("a")], 2)).toEqual({ a: 2 });
  });
  test("turns of an earlier call get no time", () => {
    expect(stampTurns(NO_TURN_TIMES, [turn("h0", true), turn("a")], 4)).toEqual({ a: 4 });
  });
});
