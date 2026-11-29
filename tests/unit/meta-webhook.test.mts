// Messenger and Instagram webhooks (supabase/functions/meta-webhook/webhook.ts).
import { createHmac } from "node:crypto";
import { leadName, parseMessages, summarize, verifySignature } from "../../supabase/functions/meta-webhook/webhook.ts";

let pass = 0, fail = 0;
const ok = (name: string, cond: unknown) => { if (cond) pass++; else { fail++; console.log("FAIL", name); } };

// ---- signature
const raw = JSON.stringify({ object: "page", entry: [] });
const sig = "sha256=" + createHmac("sha256", "s3cret").update(raw).digest("hex");
ok("valid signature", await verifySignature(raw, sig, "s3cret"));
ok("wrong secret", !(await verifySignature(raw, sig, "other")));
ok("tampered body", !(await verifySignature(raw + " ", sig, "s3cret")));
ok("missing header", !(await verifySignature(raw, null, "s3cret")));
ok("no secret configured never passes", !(await verifySignature(raw, sig, "")));
ok("uppercase hex accepted", await verifySignature(raw, sig.toUpperCase().replace("SHA256=", "sha256="), "s3cret"));

// ---- parsing
const page = {
  object: "page",
  entry: [{
    id: "PAGE",
    messaging: [
      { sender: { id: "PSID1" }, recipient: { id: "PAGE" }, timestamp: 1764400000000, message: { mid: "m1", text: "  Hola, ¿pintan oficinas? " } },
      { sender: { id: "PAGE" }, recipient: { id: "PSID1" }, timestamp: 1764400001000, message: { mid: "m2", text: "Sí", is_echo: true } },
      { sender: { id: "PSID1" }, recipient: { id: "PAGE" }, timestamp: 1764400002000, read: { watermark: 1 } },
      { sender: { id: "PSID1" }, recipient: { id: "PAGE" }, timestamp: 1764400003000, message: { mid: "m3", attachments: [{ type: "image", payload: {} }] } },
    ],
  }],
};
const fb = parseMessages(page);
ok("page object is facebook", fb.every((m) => m.channel === "facebook"));
ok("echoes and reads skipped", fb.map((m) => m.mid).join() === "m1,m3");
ok("text trimmed", fb[0].text === "Hola, ¿pintan oficinas?");
ok("time from the event", fb[0].sentAt === new Date(1764400000000).toISOString());
ok("attachment kept", fb[1].attachments.join() === "image" && fb[1].text === "");

const ig = parseMessages({
  object: "instagram",
  entry: [{
    id: "IGACCOUNT",
    messaging: [
      { sender: { id: "IGSID" }, recipient: { id: "IGACCOUNT" }, timestamp: 1, message: { mid: "i1", text: "Me encanta", reply_to: { story: { id: "s", url: "u" } } } },
      { sender: { id: "IGACCOUNT" }, recipient: { id: "IGSID" }, timestamp: 2, message: { mid: "i2", text: "Gracias" } },
      { sender: { id: "IGSID" }, recipient: { id: "IGACCOUNT" }, timestamp: 3, message: { mid: "i3", is_deleted: true } },
      { sender: { id: "IGSID" }, recipient: { id: "IGACCOUNT" }, timestamp: 4, message: { mid: "i4", attachments: [{ type: "story_mention" }] } },
    ],
  }],
});
ok("instagram object", ig.length === 2 && ig.every((m) => m.channel === "instagram"));
ok("our own account's messages skipped", !ig.some((m) => m.mid === "i2"));
ok("story reply flagged", ig[0].storyReply === true);
ok("unknown object ignored", parseMessages({ object: "user", entry: [] }).length === 0);
ok("garbage ignored", parseMessages(null).length === 0 && parseMessages({ object: "page", entry: [{ messaging: "x" }] }).length === 0);

// ---- history text
ok("summary es", summarize(fb[0]) === "Mensaje por Facebook: Hola, ¿pintan oficinas?");
ok("summary attachment", summarize(fb[1]) === "Mensaje por Facebook: [imagen]");
ok("summary story reply", summarize(ig[0]) === "Mensaje por Instagram: Me encanta (respondió a una historia)");
ok("summary mention en", summarize(ig[1], "en") === "Instagram message: [story mention]");
ok("unknown attachment", summarize({ ...fb[1], attachments: ["sticker"] }) === "Mensaje por Facebook: [adjunto]");
ok("summary capped", summarize({ ...fb[0], text: "x".repeat(5000) }).length === 4000);

// ---- names
ok("instagram name", leadName({ name: "Ana López", username: "analopez" }) === "Ana López");
ok("instagram username only", leadName({ username: "analopez" }) === "@analopez");
ok("messenger first and last", leadName({ first_name: "Luis", last_name: "Pérez" }) === "Luis Pérez");
ok("nothing known", leadName(null) === null && leadName({}) === null);

console.log(`${pass}/${pass + fail} passed`);
process.exit(fail ? 1 : 0);
