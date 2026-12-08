// Replies to Messenger / Instagram messages (supabase/functions/social-publish/replies.ts) and the
// app's own copy of the 24-hour window (src/lib/metaReplies.ts).
import { REPLY_LIMIT, replyBlocked, replyError, replySummary, sendReply } from "../../supabase/functions/social-publish/replies.ts";
import type { Graph } from "../../supabase/functions/social-publish/meta.ts";
import { replyDeadline } from "../../src/lib/metaReplies.ts";

let pass = 0, fail = 0;
const ok = (name: string, cond: unknown) => { if (cond) pass++; else { fail++; console.log("FAIL", name); } };

const now = Date.parse("2026-11-29T18:00:00Z");
const hoursAgo = (h: number) => new Date(now - h * 3600_000).toISOString();

ok("ok within the window", replyBlocked("facebook", "Hola", hoursAgo(2), now) === null);
ok("empty", replyBlocked("facebook", "   ", hoursAgo(2), now) === "reply_empty");
ok("too long", replyBlocked("facebook", "a".repeat(REPLY_LIMIT + 1), hoursAgo(2), now) === "reply_too_long");
ok("exactly the limit is fine", replyBlocked("facebook", "a".repeat(REPLY_LIMIT), hoursAgo(2), now) === null);
ok("instagram counts bytes", replyBlocked("instagram", "ñ".repeat(600), hoursAgo(2), now) === "reply_too_long");
ok("messenger counts characters", replyBlocked("facebook", "ñ".repeat(600), hoursAgo(2), now) === null);
ok("emoji count as one character", replyBlocked("facebook", "👍".repeat(REPLY_LIMIT), hoursAgo(2), now) === null);
ok("just inside 24 h", replyBlocked("instagram", "Hola", hoursAgo(23.9), now) === null);
ok("after 24 h", replyBlocked("instagram", "Hola", hoursAgo(24.1), now) === "reply_window_closed");
ok("never wrote", replyBlocked("instagram", "Hola", null, now) === "reply_window_closed");
ok("bad date", replyBlocked("instagram", "Hola", "nope", now) === "reply_window_closed");

{
  const calls: { method: string; path: string; params: Record<string, string> }[] = [];
  const graph: Graph = async (method, path, params = {}) => { calls.push({ method, path, params }); return { recipient_id: "PSID", message_id: "m_123" }; };
  const mid = await sendReply(graph, "PAGE", "PSID", "  Hola Ana  ");
  ok("returns Meta's message id", mid === "m_123");
  ok("posts to the Page's messages", calls[0].method === "POST" && calls[0].path === "PAGE/messages");
  ok("recipient", JSON.parse(calls[0].params.recipient).id === "PSID");
  ok("response type", calls[0].params.messaging_type === "RESPONSE");
  ok("trimmed text", JSON.parse(calls[0].params.message).text === "Hola Ana");
  ok("no buttons by default", JSON.parse(calls[0].params.message).quick_replies === undefined);
  await sendReply(graph, "PAGE", "PSID", "¿Nos compartes tu contacto?", true);
  const qr = JSON.parse(calls[1].params.message).quick_replies;
  ok("email and phone buttons", qr?.map((x: { content_type: string }) => x.content_type).join() === "user_email,user_phone_number");
  await sendReply(graph, "PAGE", "PSID", "¿Y tu teléfono?", "phone");
  ok("only the phone button", JSON.parse(calls[2].params.message).quick_replies?.map((x: { content_type: string }) => x.content_type).join() === "user_phone_number");
  await sendReply(graph, "PAGE", "PSID", "¿Y tu email?", "email");
  ok("only the email button", JSON.parse(calls[3].params.message).quick_replies?.map((x: { content_type: string }) => x.content_type).join() === "user_email");
}
{
  const graph: Graph = async () => ({});
  let msg = "";
  try { await sendReply(graph, "PAGE", "PSID", "x"); } catch (e) { msg = (e as Error).message; }
  ok("no id is an error", msg === "no_id");
}

ok("window error from Meta", replyError("(#10) This message is sent outside of allowed window. Learn more (10)") === "reply_window_closed");
ok("other code 10 stays as Meta wrote it", replyError("(#10) Application does not have permission for this action (10)").startsWith("(#10) Application"));
ok("before App Review", replyError("Cannot message users who are not admins, developers or testers of the app until pages_messaging permission is reviewed and the app is live. (10)") === "reply_needs_review");
ok("person unavailable", replyError("(#551) This person isn't available right now. (551)") === "reply_unavailable");
ok("unknown error kept", replyError("Something else (1)") === "Something else (1)");

ok("summary es", replySummary("instagram", " Hola Ana ", "es") === "Respuesta por Instagram: Hola Ana");
ok("summary en", replySummary("facebook", "Hi", "en") === "Facebook reply: Hi");
ok("summary notes the buttons", replySummary("facebook", "Hola", "es", true) === "Respuesta por Facebook: Hola [pidió email y teléfono]");
ok("summary notes the phone button", replySummary("facebook", "¿Y tu teléfono?", "es", "phone") === "Respuesta por Facebook: ¿Y tu teléfono? [pidió teléfono]");
ok("summary notes the email button en", replySummary("facebook", "Email?", "en", "email") === "Facebook reply: Email? [asked for email]");

// The app shows the same window as the function checks.
ok("deadline 24 h after", replyDeadline(hoursAgo(2), now)?.toISOString() === new Date(now + 22 * 3600_000).toISOString());
ok("no deadline after 24 h", replyDeadline(hoursAgo(25), now) === null);
ok("no deadline without a message", replyDeadline(null, now) === null);

console.log(`${pass}/${pass + fail} passed`);
process.exit(fail ? 1 : 0);
