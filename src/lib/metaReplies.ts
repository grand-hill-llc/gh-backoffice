// Replying to a lead that came from Messenger or Instagram Direct (migration 0019).
// Same limits the function checks (supabase/functions/social-publish/replies.ts).

export type MetaConversation = {
  id: string;
  channel: "facebook" | "instagram";
  name: string | null;
  username: string | null;
  last_message_at: string | null;
};

export const REPLY_LIMIT = 1000;
const WINDOW_MS = 24 * 60 * 60 * 1000;
export const INBOX_URL = "https://business.facebook.com/latest/inbox/all";

/** Until when Meta lets us reply, or null if the 24 hours are over. */
export function replyDeadline(lastMessageAt: string | null, now = Date.now()): Date | null {
  const last = lastMessageAt ? Date.parse(lastMessageAt) : NaN;
  if (!Number.isFinite(last) || now - last > WINDOW_MS) return null;
  return new Date(last + WINDOW_MS);
}
