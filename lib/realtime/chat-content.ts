/**
 * The spoken text of a chat-completions `delta.content`.
 *
 * Usually a string. Mistral's reasoning models stream typed parts instead while
 * they think, and the reply's first words can arrive that way too:
 * `[{type: "thinking", …}, {type: "text", text: "A camellia"}]`. Only the text
 * parts are meant to be heard.
 */
export function contentText(content: unknown): string {
  if (typeof content === "string") return content;
  if (!Array.isArray(content)) return "";
  return content
    .map((part) => (part?.type === "text" && typeof part.text === "string" ? part.text : ""))
    .join("");
}
