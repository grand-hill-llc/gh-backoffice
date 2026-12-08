// Reading Meta's messaging webhooks (Messenger and Instagram Direct). Pure logic, tested in tests/unit.

export type Channel = "facebook" | "instagram";

export type IncomingMessage = {
  channel: Channel;
  senderId: string;
  mid: string;
  text: string;
  attachments: string[]; // Meta's attachment types: image, video, audio, file, share, story_mention…
  storyReply: boolean;
  quickReply: string | null; // payload of a tapped quick reply (the email or phone, for our contact buttons)
  sentAt: string | null; // ISO
};

const HEX = (buf: ArrayBuffer) => [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");

/** Meta signs each POST with the app secret: X-Hub-Signature-256: sha256=<hex HMAC of the raw body>. */
export async function verifySignature(raw: string, header: string | null, secret: string): Promise<boolean> {
  if (!secret || !header?.startsWith("sha256=")) return false;
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const expected = HEX(await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(raw)));
  const got = header.slice(7).toLowerCase();
  if (got.length !== expected.length) return false;
  let diff = 0;
  for (let i = 0; i < got.length; i++) diff |= got.charCodeAt(i) ^ expected.charCodeAt(i);
  return diff === 0;
}

/** The messages people sent, skipping our own (echoes), reads, deliveries and reactions. */
export function parseMessages(body: unknown): IncomingMessage[] {
  const b = body as { object?: string; entry?: unknown[] } | null;
  const channel: Channel | null = b?.object === "page" ? "facebook" : b?.object === "instagram" ? "instagram" : null;
  if (!channel || !Array.isArray(b?.entry)) return [];
  const out: IncomingMessage[] = [];
  for (const e of b.entry as { id?: string; messaging?: unknown[] }[]) {
    for (const ev of (Array.isArray(e?.messaging) ? e.messaging : []) as Record<string, any>[]) {
      const m = ev?.message;
      const sender = String(ev?.sender?.id ?? "");
      if (!m || m.is_echo || m.is_deleted || !m.mid || !sender || sender === String(e?.id ?? "")) continue;
      const attachments = Array.isArray(m.attachments) ? m.attachments.map((a: { type?: string }) => String(a?.type ?? "file")) : [];
      const text = typeof m.text === "string" ? m.text.trim() : "";
      if (!text && attachments.length === 0) continue;
      out.push({
        channel,
        senderId: sender,
        mid: String(m.mid),
        text,
        attachments,
        storyReply: !!m.reply_to?.story,
        quickReply: typeof m.quick_reply?.payload === "string" ? m.quick_reply.payload : null,
        sentAt: typeof ev.timestamp === "number" ? new Date(ev.timestamp).toISOString() : null,
      });
    }
  }
  return out;
}

const COPY = {
  es: {
    prefix: { facebook: "Mensaje por Facebook", instagram: "Mensaje por Instagram" },
    storyReply: "respondió a una historia",
    kinds: { image: "imagen", video: "video", ig_reel: "reel", reel: "reel", audio: "audio", file: "archivo", share: "publicación compartida", story_mention: "mención en una historia", other: "adjunto" },
  },
  en: {
    prefix: { facebook: "Facebook message", instagram: "Instagram message" },
    storyReply: "replied to a story",
    kinds: { image: "image", video: "video", ig_reel: "reel", reel: "reel", audio: "audio", file: "file", share: "shared post", story_mention: "story mention", other: "attachment" },
  },
};

/** What goes in the lead's history: "Mensaje por Instagram: Hola… [imagen]". */
export function summarize(m: IncomingMessage, lang: "es" | "en" = "es"): string {
  const c = COPY[lang];
  const extras = m.attachments.map((a) => `[${c.kinds[a as keyof typeof c.kinds] ?? c.kinds.other}]`);
  if (m.storyReply) extras.unshift(`(${c.storyReply})`);
  return `${c.prefix[m.channel]}: ${[m.text, ...extras].filter(Boolean).join(" ")}`.slice(0, 4000);
}

/** Lead name from what Meta tells us about the person. */
export function leadName(profile: { name?: string; first_name?: string; last_name?: string; username?: string } | null): string | null {
  if (!profile) return null;
  const full = profile.name?.trim() || [profile.first_name, profile.last_name].filter(Boolean).join(" ").trim();
  if (full) return full;
  return profile.username ? `@${profile.username}` : null;
}

const EMAIL = /[A-Z0-9._%+-]+@[A-Z0-9-]+(?:\.[A-Z0-9-]+)*\.[A-Z]{2,}/i;
const PHONE = /\+?\(?\d[\d\s().-]{7,}\d/g;

/**
 * Email and phone the person wrote in a message ("mi correo es ana@x.com, cel 305 555 1234"),
 * also what Messenger sends when they tap a "share my email / phone" quick reply.
 * A phone is 10 to 15 digits, so prices, dates and zip codes don't count.
 */
export function contactFrom(text: string): { email: string | null; phone: string | null } {
  const email = text.match(EMAIL)?.[0].toLowerCase() ?? null;
  const rest = email ? text.replace(EMAIL, " ") : text;
  let phone: string | null = null;
  for (const m of rest.matchAll(PHONE)) {
    const digits = m[0].replace(/\D/g, "");
    if (digits.length >= 10 && digits.length <= 15) {
      phone = m[0].trim().replace(/[\s.-]+$/, "");
      break;
    }
  }
  return { email, phone };
}

/**
 * Messenger hides the other quick replies once one is tapped, so a person who shares their email
 * never sees the phone button (and the other way round). When they tap one of our contact buttons
 * and the lead still lacks the other detail, this says which to ask for next. Only tapped buttons
 * count, so a typed message never triggers an automatic reply, and answering the follow-up fills
 * the last gap, so it can't loop.
 */
export function nextContactAsk(
  m: Pick<IncomingMessage, "channel" | "quickReply">,
  lead: { email: string | null; phone: string | null } | null,
): "email" | "phone" | null {
  if (m.channel !== "facebook" || !m.quickReply || !lead) return null;
  const shared = contactFrom(m.quickReply);
  if (shared.email && !lead.phone?.trim()) return "phone";
  if (!shared.email && shared.phone && !lead.email?.trim()) return "email";
  return null;
}

/** The follow-up message, in both languages since we don't know the person's. */
export const CONTACT_FOLLOW_UP = {
  phone: "¡Gracias! ¿Y tu teléfono? / Thanks! And your phone number?",
  email: "¡Gracias! ¿Y tu email? / Thanks! And your email?",
};
