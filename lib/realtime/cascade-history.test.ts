import { expect, test } from "bun:test";
import { CascadeHistory } from "./cascade-history";

test("speech that goes on before an answer is one message", () => {
  const history = new CascadeHistory("en");
  history.user("Hello there.");
  history.user("What's the news?");
  history.assistant("Snow fell.");
  history.user("Where?");
  expect(history.messages).toEqual([
    { role: "user", content: "Hello there. What's the news?" },
    { role: "assistant", content: "Snow fell." },
    { role: "user", content: "Where?" },
  ]);
});

test("a reply nobody heard leaves no trace, and Japanese joins without a space", () => {
  const history = new CascadeHistory("ja");
  history.user("こんにちは。");
  history.assistant("");
  history.user("元気？");
  expect(history.messages).toEqual([{ role: "user", content: "こんにちは。元気？" }]);
});
