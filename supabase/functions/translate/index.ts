// Grand Hill Back Office — translate Edge Function
//
// Translates the texts of a client proposal (bid title, scope, estimate lines and units,
// standard terms) with Claude, for a signed-in super admin or admin. It only returns the
// translations: the app shows them in editable fields and a person saves them.
//
// Deploy: see README ("Propuestas en español"). Secret: ANTHROPIC_API_KEY.

import Anthropic from "npm:@anthropic-ai/sdk@1.19.0";
import { createClient } from "jsr:@supabase/supabase-js@2";
import { ANSWER_SCHEMA, parseTranslateRequest, readAnswer, systemPrompt, userContent } from "./logic.ts";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, "Content-Type": "application/json" } });

const anthropic = new Anthropic({ apiKey: Deno.env.get("ANTHROPIC_API_KEY") });

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return json({ error: "method_not_allowed" }, 405);

  const admin = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  // Who is calling, and are they staff?
  const token = (req.headers.get("Authorization") ?? "").replace(/^Bearer\s+/i, "");
  const { data: caller, error: callerError } = await admin.auth.getUser(token);
  if (callerError || !caller.user) return json({ error: "unauthorized" }, 401);
  const { data: me } = await admin.from("profiles").select("role").eq("id", caller.user.id).maybeSingle();
  if (me?.role !== "super_admin" && me?.role !== "admin") return json({ error: "forbidden" }, 403);

  if (!Deno.env.get("ANTHROPIC_API_KEY")) return json({ error: "not_configured" }, 500);

  const parsed = parseTranslateRequest(await req.json().catch(() => null));
  if ("error" in parsed) return json({ error: parsed.error }, 400);

  try {
    const response = await anthropic.beta.messages.create({
      model: "claude-opus-5-5",
      max_tokens: 16000,
      // If a safety classifier declines, the API retries on its default fallback model.
      betas: ["server-side-fallback-2026-07-01"],
      fallbacks: "default",
      output_config: { effort: "low", format: { type: "json_schema", schema: ANSWER_SCHEMA } },
      system: systemPrompt(parsed.to),
      messages: [{ role: "user", content: userContent(parsed) }],
    });

    if (response.stop_reason === "refusal") return json({ error: "refused" }, 502);
    if (response.stop_reason === "max_tokens") return json({ error: "too_long" }, 400);
    const text = response.content.find((b) => b.type === "text");
    if (!text || text.type !== "text") return json({ error: "bad_answer" }, 502);

    const translations = readAnswer(text.text, parsed);
    if ("error" in translations) return json(translations, 502);
    return json({ translations });
  } catch (error) {
    if (error instanceof Anthropic.RateLimitError) return json({ error: "busy" }, 503);
    if (error instanceof Anthropic.AuthenticationError) return json({ error: "not_configured" }, 500);
    if (error instanceof Anthropic.APIError) {
      console.error("translate: API error", error.status, error.message);
      return json({ error: "failed" }, 502);
    }
    console.error("translate: failed", error);
    return json({ error: "failed" }, 502);
  }
});
