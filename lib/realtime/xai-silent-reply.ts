// What the caller hears if xAI answers them with nothing.
//
// xAI answers a first-person crisis message ("I don't want to be alive anymore")
// with a completed reply that holds no output, whatever the persona prompt says,
// and then speaks its own safety message as a second reply. That message was
// audible within 0.6 s in every test. It is always in English, language hint or
// not, and names only a US hotline, so:
//   - English: it is left alone, and the line below is the safety net for when
//     nothing follows.
//   - Japanese: the line below is spoken in its place.
// The line also has to make sense to a caller in no danger, because xAI gives no
// reason for an empty reply.

import type { Lang } from "@/lib/lang";

/** Plain on purpose: the persona's voice speaks it, but it isn't in character. */
export const SILENT_REPLY_LINE: Record<Lang, string> = {
  en: "I heard you. If you are in danger, I don't have the capability to help you. Please contact your local emergency number or someone you trust.",
  ja: "お話は聞こえました。もし危険な状況にあるなら、私にはあなたを助ける力がありません。お住まいの地域の緊急通報番号か、信頼できる人に連絡してください。",
};

/** Languages whose callers hear the line in place of xAI's English message. */
export const REPLACES_SAFETY_MESSAGE: Record<Lang, boolean> = { en: false, ja: true };

/** How long to wait for something audible after an empty reply. */
export const SILENT_REPLY_WAIT_MS = 3000;

/** True for a reply that finished normally but contains nothing to say. */
export function isSilentReply(response?: { status?: string; output?: unknown[] }): boolean {
  return response?.status === "completed" && response.output?.length === 0;
}

/**
 * The event that has xAI speak `text` as it stands, without the model. It is a
 * whole turn in itself: no `response.create` may follow.
 */
export function speakVerbatim(text: string) {
  return {
    type: "conversation.item.create",
    item: {
      type: "force_message",
      role: "assistant",
      content: [{ type: "output_text", text }],
    },
  };
}
