import { describe, expect, test } from "bun:test";
import { ToolFollowUp } from "./tool-follow-up";

describe("ToolFollowUp", () => {
  test("a response without calls needs no follow-up", () => {
    const f = new ToolFollowUp();
    f.responseStarted();
    expect(f.responseEnded(false)).toBe(false);
  });

  test("asks once, whichever of the call and the response ends last", () => {
    const callLast = new ToolFollowUp();
    callLast.responseStarted();
    callLast.callStarted("a");
    callLast.callStarted("a");
    expect(callLast.responseEnded(false)).toBe(false);
    expect(callLast.callFinished("a")).toBe(true);
    expect(callLast.callFinished("a")).toBe(false);

    const responseLast = new ToolFollowUp();
    responseLast.responseStarted();
    responseLast.callStarted("a");
    expect(responseLast.callFinished("a")).toBe(false);
    expect(responseLast.responseEnded(false)).toBe(true);
  });

  test("waits for every call", () => {
    const f = new ToolFollowUp();
    f.responseStarted();
    f.callStarted("a");
    f.callStarted("b");
    f.responseEnded(false);
    expect(f.callFinished("a")).toBe(false);
    expect(f.callFinished("b")).toBe(true);
  });

  test("waits for a response that started while the call ran", () => {
    const f = new ToolFollowUp();
    f.responseStarted();
    f.callStarted("a");
    f.responseEnded(false);
    f.responseStarted();
    expect(f.callFinished("a")).toBe(false);
    expect(f.responseEnded(false)).toBe(true);
  });

  test("a cancelled response drops its calls", () => {
    const f = new ToolFollowUp();
    f.responseStarted();
    f.callStarted("a");
    expect(f.responseEnded(true)).toBe(false);
    expect(f.callFinished("a")).toBe(false);
  });
});
