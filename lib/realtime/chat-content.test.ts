import { describe, expect, test } from "bun:test";
import { contentText } from "./chat-content";

describe("contentText", () => {
  test("a string is the text", () => {
    expect(contentText("こんにちは")).toBe("こんにちは");
  });

  test("typed parts: only text is spoken, never the thinking", () => {
    const thinking = { type: "thinking", thinking: [{ type: "text", text: "I will" }] };
    expect(contentText([thinking])).toBe("");
    expect(contentText([thinking, { type: "text", text: "A camellia" }])).toBe("A camellia");
  });

  test("anything else is silent", () => {
    for (const content of [undefined, null, 3, {}, [null, "x", { type: "text" }]]) {
      expect(contentText(content)).toBe("");
    }
  });
});
