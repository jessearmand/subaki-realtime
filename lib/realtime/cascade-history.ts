// What the language model is told has been said so far in a cascade call.

import type { Lang } from "@/lib/lang";

export interface HistoryMessage {
  role: "user" | "assistant";
  content: string;
}

export class CascadeHistory {
  readonly messages: HistoryMessage[] = [];
  private readonly space: string;

  constructor(lang: Lang) {
    this.space = lang === "ja" ? "" : " ";
  }

  /** Two pieces of one utterance, in this language's spelling. */
  join(a: string, b: string): string {
    return a && b ? a + this.space + b : a || b;
  }

  /**
   * The visitor spoke. While their last words are still unanswered this is more
   * of the same turn; some chat APIs also refuse two user messages in a row.
   */
  user(text: string): void {
    const last = this.messages.at(-1);
    if (last?.role === "user") last.content = this.join(last.content, text);
    else this.messages.push({ role: "user", content: text });
  }

  /** The visitor heard this. A reply nobody heard was never said. */
  assistant(text: string): void {
    if (text) this.messages.push({ role: "assistant", content: text });
  }
}
