import { describe, expect, test } from "bun:test";
import { beyond } from "./late-transcript";

describe("beyond", () => {
  test("the same words, however they are written, add nothing", () => {
    expect(beyond("what is the weather", "What is the weather?")).toBe("");
    expect(beyond("what is the wether", "What is the weather?")).toBe("");
    expect(beyond("椿の花言葉は", "椿の花言葉は？")).toBe("");
  });

  test("a word the partial had only begun is not new", () => {
    expect(beyond("tell me the wea", "Tell me the weather.")).toBe("");
    expect(beyond("tell me the wea", "Tell me the weather in Kyoto.")).toBe("in Kyoto.");
  });

  test("words that follow are new", () => {
    expect(beyond("I was thinking", "I was thinking, maybe tomorrow?")).toBe("maybe tomorrow?");
    expect(beyond("今日は", "今日は、京都に行きます。")).toBe("京都に行きます。");
  });

  test("another utterance is new as a whole", () => {
    expect(beyond("what is the weather", "Will it snow?")).toBe("Will it snow?");
    expect(beyond("what is the weather", "What")).toBe("What");
    expect(beyond("", "Hello.")).toBe("Hello.");
  });
});
