import { expect, test } from "bun:test";
import { resolveXaiAgent } from "./xai-agent";
import { isSilentReply } from "./xai-silent-reply";

test("only a completed reply without output is silent", () => {
  expect(isSilentReply({ status: "completed", output: [] })).toBe(true);
  expect(isSilentReply({ status: "completed", output: [{ type: "message" }] })).toBe(false);
  // An interrupted reply may be empty too, and the caller meant that.
  expect(isSilentReply({ status: "cancelled", output: [] })).toBe(false);
  expect(isSilentReply({ status: "completed" })).toBe(false);
  expect(isSilentReply(undefined)).toBe(false);
});

test("the spoken line is in the session's language, for every persona", () => {
  for (const id of ["aria", "echo", undefined]) {
    expect(resolveXaiAgent(id, "en").silentReplyLine).toStartWith("I heard you.");
    expect(resolveXaiAgent(id, "ja").silentReplyLine).toMatch(/緊急通報番号/);
    expect(resolveXaiAgent(id, "en").replacesSafetyMessage).toBe(false);
    expect(resolveXaiAgent(id, "ja").replacesSafetyMessage).toBe(true);
  }
});
