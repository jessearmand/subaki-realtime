// Cuts a streaming reply into clauses a text-to-speech model can start on, so
// the voice begins with the first clause instead of after the whole reply.

// Western marks end a sentence only before a space or the end of what has
// arrived ("3.5"). Japanese ones need no space, and take a closing bracket along.
const SENTENCE_END = /[.!?](?=\s|$)|[。！？]+[」』）]*/;
const CLAUSE_BREAK = /[,;:](?=\s)/;
const CLAUSE_BREAK_JA = /[、；：]/;
/** Below this, a comma isn't worth a break. Japanese says as much in fewer characters. */
const MIN_CLAUSE = 30;
const MIN_CLAUSE_JA = 20;

function cutAfter(buf: string, match: RegExpMatchArray | null): [string, string] | null {
  if (match?.index == null) return null;
  const cut = match.index + match[0].length;
  return [buf.slice(0, cut).trim(), buf.slice(cut)];
}

/** The first speakable clause and the rest, or null while there is none yet. */
export function nextClause(buf: string): [string, string] | null {
  return (
    cutAfter(buf, buf.match(SENTENCE_END)) ??
    (buf.length >= MIN_CLAUSE ? cutAfter(buf, buf.match(CLAUSE_BREAK)) : null) ??
    (buf.length >= MIN_CLAUSE_JA ? cutAfter(buf, buf.match(CLAUSE_BREAK_JA)) : null)
  );
}
