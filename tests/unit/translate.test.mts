// Proposal translations: the translate Edge Function's checks (supabase/functions/translate/logic.ts)
// and the app's choice of texts (src/lib/proposalTexts.ts).
import { parseTranslateRequest, readAnswer, systemPrompt, userContent, LIMITS } from "../../supabase/functions/translate/logic.ts";
import { missingSpanish, pick, proposalTexts } from "../../src/lib/proposalTexts.ts";

let pass = 0, fail = 0;
const ok = (name: string, cond: unknown) => { if (cond) pass++; else { fail++; console.log("FAIL", name); } };
const err = (r: unknown) => (r as { error?: string }).error;

// Request checks
const base = { to: "es", items: [{ key: "title", kind: "title", text: "Office repaint" }, { key: "scope", kind: "scope", text: "Paint walls.\nTwo coats." }] };
const r = parseTranslateRequest(base);
ok("valid request", !("error" in r) && r.items.length === 2 && r.to === "es");
ok("not an object", err(parseTranslateRequest(null)) === "invalid_body");
ok("bad language", err(parseTranslateRequest({ ...base, to: "fr" })) === "invalid_language");
ok("items not a list", err(parseTranslateRequest({ ...base, items: "x" })) === "invalid_items");
ok("bad kind", err(parseTranslateRequest({ to: "es", items: [{ key: "a", kind: "email", text: "x" }] })) === "invalid_items");
ok("duplicate key", err(parseTranslateRequest({ to: "es", items: [{ key: "a", kind: "line", text: "x" }, { key: "a", kind: "line", text: "y" }] })) === "invalid_items");
ok("text not a string", err(parseTranslateRequest({ to: "es", items: [{ key: "a", kind: "line", text: 3 }] })) === "invalid_items");
const blanks = parseTranslateRequest({ to: "es", items: [{ key: "a", kind: "line", text: "  " }, { key: "b", kind: "unit", text: "sq ft" }] });
ok("blank texts dropped", !("error" in blanks) && blanks.items.length === 1 && blanks.items[0].key === "b");
ok("only blanks", err(parseTranslateRequest({ to: "es", items: [{ key: "a", kind: "line", text: "" }] })) === "nothing_to_translate");
ok("one text too long", err(parseTranslateRequest({ to: "es", items: [{ key: "a", kind: "terms", text: "x".repeat(LIMITS.chars + 1) }] })) === "too_long");
ok("too many", err(parseTranslateRequest({ to: "es", items: Array.from({ length: LIMITS.items + 1 }, (_, i) => ({ key: `k${i}`, kind: "line", text: "x" })) })) === "too_many");
ok("total too long", err(parseTranslateRequest({ to: "es", items: Array.from({ length: 4 }, (_, i) => ({ key: `k${i}`, kind: "terms", text: "x".repeat(9000) })) })) === "too_long");

// Prompt
ok("prompt names both languages", /from English .* to Spanish/.test(systemPrompt("es")) && /from Spanish .* to English/.test(systemPrompt("en")));
ok("prompt keeps numbers", /numbers, amounts/.test(systemPrompt("es")));
ok("user content is the items", JSON.parse(userContent(r as never)).items[1].text === "Paint walls.\nTwo coats.");

// Answer checks
const req = r as Exclude<typeof r, { error: string }>;
const good = readAnswer(JSON.stringify({ items: [{ key: "scope", text: "Pintar paredes.\nDos manos. " }, { key: "title", text: "Repintado de oficina" }] }), req);
ok("good answer", !("error" in good) && good.title === "Repintado de oficina" && good.scope === "Pintar paredes.\nDos manos.");
ok("not JSON", err(readAnswer("hola", req)) === "bad_answer");
ok("missing key", err(readAnswer(JSON.stringify({ items: [{ key: "title", text: "x" }] }), req)) === "bad_answer");
ok("unknown key", err(readAnswer(JSON.stringify({ items: [{ key: "title", text: "x" }, { key: "other", text: "y" }] }), req)) === "bad_answer");
ok("repeated key", err(readAnswer(JSON.stringify({ items: [{ key: "title", text: "x" }, { key: "title", text: "y" }] }), req)) === "bad_answer");
ok("empty translation", err(readAnswer(JSON.stringify({ items: [{ key: "title", text: "x" }, { key: "scope", text: " " }] }), req)) === "bad_answer");

// App side: which texts, and which language is shown
const bid = { title: "Office repaint", scope: " Paint walls ", title_es: "Repintado de oficina", scope_es: null };
const lines = [
  { id: "1", description: "Walls", unit: "sq ft", description_es: "Paredes", unit_es: null },
  { id: "2", description: "Doors", unit: null, description_es: null, unit_es: null },
];
const texts = proposalTexts(bid, lines, { en: "Deposit 30%", es: "" });
ok("texts in reading order", texts.map((t) => t.key).join() === "title,scope,line:1,unit:1,line:2,terms");
ok("trimmed", texts[1].en === "Paint walls");
ok("missing spanish", missingSpanish(texts).map((t) => t.key).join() === "scope,unit:1,line:2,terms");
ok("no scope, no terms", proposalTexts({ ...bid, scope: null }, [], { en: null, es: null }).length === 1);
ok("pick spanish", pick("Walls", "Paredes", "es") === "Paredes");
ok("pick falls back to english", pick("Walls", "  ", "es") === "Walls");
ok("pick english", pick("Walls", "Paredes", "en") === "Walls");
ok("pick nothing", pick(null, null, "es") === null);

console.log(`${pass}/${pass + fail} passed`);
process.exit(fail ? 1 : 0);
