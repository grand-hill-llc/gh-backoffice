// Grand Hill Back Office — meta-webhook Edge Function
//
// Receives Meta's messaging webhooks for the Grand Hill Page (Messenger) and the Instagram account,
// and turns each person who writes into a lead (migration 0018, public.ingest_meta_message). An email or
// phone written in the message fills the lead's contact details (0020).
//
//   GET   Meta's one-time check when the webhook is configured: answers hub.challenge when
//         hub.verify_token matches META_VERIFY_TOKEN.
//   POST  Message events, signed by Meta with the app secret (X-Hub-Signature-256, META_APP_SECRET).
//
// Deployed with --no-verify-jwt (Meta has no Supabase session). Secrets: META_VERIFY_TOKEN,
// META_APP_SECRET, and META_ACCESS_TOKEN + META_PAGE_ID from social-publish (to read the person's name).
// Setup: README ("Mensajes de Facebook e Instagram").

import { createClient } from "jsr:@supabase/supabase-js@2";
import { GRAPH_VERSION } from "../social-publish/meta.ts";
import { contactFrom, leadName, parseMessages, summarize, verifySignature } from "./webhook.ts";

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

async function graphGet(path: string, params: Record<string, string>, token: string): Promise<Record<string, unknown> | null> {
  const url = new URL(`https://graph.facebook.com/${GRAPH_VERSION}/${path}`);
  for (const [k, v] of Object.entries(params)) url.searchParams.set(k, v);
  url.searchParams.set("access_token", token);
  try {
    const res = await fetch(url);
    const data = (await res.json()) as Record<string, unknown>;
    return res.ok && !data.error ? data : null;
  } catch {
    return null;
  }
}

Deno.serve(async (req) => {
  const url = new URL(req.url);

  if (req.method === "GET") {
    const token = Deno.env.get("META_VERIFY_TOKEN") ?? "";
    if (token && url.searchParams.get("hub.mode") === "subscribe" && url.searchParams.get("hub.verify_token") === token) {
      return new Response(url.searchParams.get("hub.challenge") ?? "", { status: 200 });
    }
    return new Response("forbidden", { status: 403 });
  }
  if (req.method !== "POST") return json({ error: "method_not_allowed" }, 405);

  const raw = await req.text();
  if (!(await verifySignature(raw, req.headers.get("X-Hub-Signature-256"), Deno.env.get("META_APP_SECRET") ?? ""))) {
    return json({ error: "invalid_signature" }, 401);
  }
  let body: unknown;
  try {
    body = JSON.parse(raw);
  } catch {
    return json({ error: "bad_request" }, 400);
  }

  const messages = parseMessages(body);
  if (!messages.length) return json({ ok: true, messages: 0 });

  const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const settings = await db.from("app_settings").select("*").maybeSingle();
  const lang = settings.data?.staff_lang === "en" ? "en" : "es";

  // The Page token reads the person's name; only needed the first time someone writes.
  let pageToken: string | null | undefined;
  const getPageToken = async () => {
    if (pageToken !== undefined) return pageToken;
    const sys = Deno.env.get("META_ACCESS_TOKEN");
    const pageId = Deno.env.get("META_PAGE_ID");
    pageToken = sys && pageId ? ((await graphGet(pageId, { fields: "access_token" }, sys))?.access_token as string | undefined) ?? null : null;
    return pageToken;
  };

  let failed = 0;
  for (const m of messages) {
    const { data: known } = await db
      .from("meta_conversations")
      .select("name, username")
      .eq("channel", m.channel)
      .eq("sender_id", m.senderId)
      .maybeSingle();
    let profile: Record<string, unknown> | null = null;
    if (!known?.name) {
      const token = await getPageToken();
      if (token) {
        profile = await graphGet(m.senderId, { fields: m.channel === "instagram" ? "name,username" : "first_name,last_name" }, token);
      }
    }
    const name = leadName(profile as Parameters<typeof leadName>[0]);
    const contact = contactFrom(m.text);
    const { error } = await db.rpc("ingest_meta_message", {
      p_channel: m.channel,
      p_sender_id: m.senderId,
      p_mid: m.mid,
      p_summary: summarize(m, lang),
      p_sent_at: m.sentAt,
      p_name: name,
      p_username: typeof profile?.username === "string" ? profile.username : null,
      p_lead_name: name ?? (known?.name as string | undefined) ?? null,
      p_email: contact.email,
      p_phone: contact.phone,
    });
    if (error) failed++;
  }

  // A failure makes Meta send the batch again later; messages already recorded are skipped then.
  return failed ? json({ error: "ingest_failed", failed }, 500) : json({ ok: true, messages: messages.length });
});
