// Replying from a lead to the person who wrote on Messenger or Instagram Direct (migration 0019).
// Pure logic: the HTTP call is injected, so tests run it against a fake Graph API.

import { PublishError, type Graph } from "./meta.ts";

export type Channel = "facebook" | "instagram";

/** Longest reply the app sends. Instagram allows 1000 bytes; Messenger more. */
export const REPLY_LIMIT = 1000;
/** Meta only lets a business reply this long after the person's last message. */
export const REPLY_WINDOW_MS = 24 * 60 * 60 * 1000;

/** Why this reply can't be sent, or null. Checked before calling Meta. */
export function replyBlocked(channel: Channel, text: string, lastMessageAt: string | null, now = Date.now()): string | null {
  const t = text.trim();
  if (!t) return "reply_empty";
  if ([...t].length > REPLY_LIMIT) return "reply_too_long";
  if (channel === "instagram" && new TextEncoder().encode(t).length > 1000) return "reply_too_long";
  const last = lastMessageAt ? Date.parse(lastMessageAt) : NaN;
  if (!Number.isFinite(last) || now - last > REPLY_WINDOW_MS) return "reply_window_closed";
  return null;
}

/** Sends the text with the Page token; Instagram messages go through the same Page endpoint. Returns Meta's message id. */
export async function sendReply(graph: Graph, pageId: string, recipientId: string, text: string): Promise<string> {
  const r = await graph("POST", `${pageId}/messages`, {
    recipient: JSON.stringify({ id: recipientId }),
    messaging_type: "RESPONSE",
    message: JSON.stringify({ text: text.trim() }),
  });
  const mid = typeof r.message_id === "string" ? r.message_id : "";
  if (!mid) throw new PublishError("no_id");
  return mid;
}

/** Meta's errors that the person in the app can act on, as our own keys; anything else stays as Meta wrote it. */
export function replyError(message: string): string {
  if (/outside (of )?(the )?allowed window/i.test(message)) return "reply_window_closed";
  if (/\(551\)$|isn't available|not available/i.test(message)) return "reply_unavailable";
  return message.slice(0, 500);
}

const PREFIX = {
  es: { facebook: "Respuesta por Facebook", instagram: "Respuesta por Instagram" },
  en: { facebook: "Facebook reply", instagram: "Instagram reply" },
};

/** What goes in the lead's history: "Respuesta por Instagram: Hola Ana…". */
export function replySummary(channel: Channel, text: string, lang: "es" | "en" = "es"): string {
  return `${PREFIX[lang][channel]}: ${text.trim()}`.slice(0, 4000);
}
