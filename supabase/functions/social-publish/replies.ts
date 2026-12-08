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

/** Messenger buttons that fill in the person's own email and phone; tapping one sends it back as a message. */
export const CONTACT_QUICK_REPLIES = [{ content_type: "user_email" }, { content_type: "user_phone_number" }];

/**
 * Sends the text with the Page token; Instagram messages go through the same Page endpoint.
 * askContact (Messenger only) adds the email and phone buttons, true for both or "email" / "phone"
 * for one. Returns Meta's message id.
 */
export async function sendReply(
  graph: Graph,
  pageId: string,
  recipientId: string,
  text: string,
  askContact: boolean | "email" | "phone" = false,
): Promise<string> {
  const message: Record<string, unknown> = { text: text.trim() };
  if (askContact === true) message.quick_replies = CONTACT_QUICK_REPLIES;
  else if (askContact) message.quick_replies = [CONTACT_QUICK_REPLIES[askContact === "email" ? 0 : 1]];
  const r = await graph("POST", `${pageId}/messages`, {
    recipient: JSON.stringify({ id: recipientId }),
    messaging_type: "RESPONSE",
    message: JSON.stringify(message),
  });
  const mid = typeof r.message_id === "string" ? r.message_id : "";
  if (!mid) throw new PublishError("no_id");
  return mid;
}

/** Meta's errors that the person in the app can act on, as our own keys; anything else stays as Meta wrote it. */
export function replyError(message: string): string {
  if (/outside (of )?(the )?allowed window/i.test(message)) return "reply_window_closed";
  // Before App Review, Meta only lets the app message people with a role on it.
  if (/not admins, developers or testers|until .*permission is reviewed/i.test(message)) return "reply_needs_review";
  if (/\(551\)$|isn't available|not available/i.test(message)) return "reply_unavailable";
  return message.slice(0, 500);
}

const PREFIX = {
  es: { facebook: "Respuesta por Facebook", instagram: "Respuesta por Instagram" },
  en: { facebook: "Facebook reply", instagram: "Instagram reply" },
};
const ASKED = {
  es: { both: "[pidió email y teléfono]", email: "[pidió email]", phone: "[pidió teléfono]" },
  en: { both: "[asked for email and phone]", email: "[asked for email]", phone: "[asked for phone]" },
};

/** What goes in the lead's history: "Respuesta por Instagram: Hola Ana…". */
export function replySummary(
  channel: Channel,
  text: string,
  lang: "es" | "en" = "es",
  askContact: boolean | "email" | "phone" = false,
): string {
  const note = askContact ? ` ${ASKED[lang][askContact === true ? "both" : askContact]}` : "";
  return `${PREFIX[lang][channel]}: ${text.trim()}${note}`.slice(0, 4000);
}
