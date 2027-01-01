import { expect, test } from "bun:test";
import { nextClause } from "./clauses";

/** Feed a reply in as it streams, one character at a time. */
function clausesOf(reply: string): string[] {
  const out: string[] = [];
  let buf = "";
  for (const ch of reply) {
    buf += ch;
    for (let cut = nextClause(buf); cut; cut = nextClause(buf)) {
      out.push(cut[0]);
      buf = cut[1];
    }
  }
  return buf.trim() ? [...out, buf.trim()] : out;
}

test("English breaks at sentences, and at commas only once there is enough", () => {
  expect(clausesOf("Hello, friend. Sit down!")).toEqual(["Hello, friend.", "Sit down!"]);
  expect(nextClause("Hello, friend")).toBeNull();
  expect(nextClause("When the snow has settled on the branches, listen")?.[0]).toBe(
    "When the snow has settled on the branches,",
  );
});

test("Japanese breaks without spaces", () => {
  expect(clausesOf("ようこそ。今日は何を整えましょうか？")).toEqual([
    "ようこそ。",
    "今日は何を整えましょうか？",
  ]);
  expect(nextClause("はい、わかりました")).toBeNull();
  expect(nextClause("雪が枝の上に静かに積もるころ、耳を澄ませてください")?.[0]).toEndWith("、");
});

test("nothing is lost between the clauses", () => {
  const reply = "「静かに。」と椿は言いました。月は、夜空に浮かぶ優しい灯りです。Good night.";
  expect(clausesOf(reply).join("")).toBe(reply);
});
