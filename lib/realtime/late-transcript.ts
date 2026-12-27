// Transcripts that arrive after the call stopped waiting for them.
//
// When a final transcript is overdue, the call answers the partial one. The
// transcriber doesn't know that: it still sends the final, or goes on extending
// the same utterance. Transcripts carry no utterance id, so what was already
// taken is recognized by its text, allowing for the small corrections a final
// makes ("what is the wether" → "What is the weather?").

/** After this long, the same words are the visitor repeating themselves. */
const LATE_MS = 15_000;
/** The share of characters a correction may change. */
const MAX_CHANGED = 0.3;

const isWordChar = (char: string | undefined) => !!char && /[\p{L}\p{N}]/u.test(char);
/** Scripts written with spaces, where a cut inside a word can be seen. */
const isSpacedChar = (char: string | undefined) =>
  isWordChar(char) && !/[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}ー]/u.test(char!);

/** Letters and digits only, each with the index just after it in `text`. */
function letters(text: string): { char: string; end: number }[] {
  const out: { char: string; end: number }[] = [];
  let end = 0;
  for (const char of text) {
    end += char.length;
    if (isWordChar(char)) out.push({ char: char.toLowerCase(), end });
  }
  return out;
}

/** What `text` says beyond `taken`; all of it, if it doesn't begin with that. */
export function beyond(taken: string, text: string): string {
  const a = letters(taken);
  const b = letters(text);
  if (a.length === 0) return text;

  // Edit distance from all of `a` to every beginning of `b`.
  let row = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const next = [i];
    for (let j = 1; j <= b.length; j++) {
      const swap = row[j - 1] + (a[i - 1].char === b[j - 1].char ? 0 : 1);
      next.push(Math.min(swap, row[j] + 1, next[j - 1] + 1));
    }
    row = next;
  }
  const distance = Math.min(...row);
  if (distance > a.length * MAX_CHANGED) return text;

  const match = row.lastIndexOf(distance);
  let cut = match > 0 ? b[match - 1].end : 0;
  // A partial can stop inside a word, which the final then completes.
  if (isSpacedChar(text[cut - 1])) while (isSpacedChar(text[cut])) cut++;
  const rest = text.slice(cut);
  return letters(rest).length > 0 ? rest.replace(/^[^\p{L}\p{N}]+/u, "") : "";
}

/** Remembers the transcript that was taken without its final. */
export class LateTranscripts {
  private taken: { text: string; at: number } | null = null;

  /** The wait for a final is over, and `text` was taken as it stood. */
  take(text: string): void {
    this.taken = { text, at: performance.now() };
  }

  /** The final has come, or can't any more. */
  clear(): void {
    this.taken = null;
  }

  /** Whether a final is still owed for words already taken. */
  get pending(): boolean {
    return !!this.taken && performance.now() - this.taken.at < LATE_MS;
  }

  /** The part of a transcript that hasn't been taken yet. */
  fresh(text: string): string {
    return this.taken && this.pending ? beyond(this.taken.text, text) : text;
  }
}
