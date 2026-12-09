// Grand Hill Back Office — translate: request checks, prompt and answer checks.
// Pure functions (no Deno, no network) so the tests can run them in Node.

export type Lang = "en" | "es";
export type Kind = "title" | "scope" | "line" | "unit" | "terms";
export type Item = { key: string; kind: Kind; text: string };
export type TranslateRequest = { to: Lang; items: Item[] };

export const LIMITS = { items: 80, chars: 10000, total: 30000 };
const KINDS: Kind[] = ["title", "scope", "line", "unit", "terms"];

/** Checks the body sent by the app. Empty texts are dropped: there is nothing to translate. */
export function parseTranslateRequest(body: unknown): TranslateRequest | { error: string } {
  if (!body || typeof body !== "object") return { error: "invalid_body" };
  const b = body as Record<string, unknown>;
  if (b.to !== "es" && b.to !== "en") return { error: "invalid_language" };
  if (!Array.isArray(b.items)) return { error: "invalid_items" };
  const items: Item[] = [];
  const keys = new Set<string>();
  for (const raw of b.items) {
    if (!raw || typeof raw !== "object") return { error: "invalid_items" };
    const { key, kind, text } = raw as Record<string, unknown>;
    if (typeof key !== "string" || !key || key.length > 100 || keys.has(key)) return { error: "invalid_items" };
    if (!KINDS.includes(kind as Kind)) return { error: "invalid_items" };
    if (typeof text !== "string") return { error: "invalid_items" };
    if (text.length > LIMITS.chars) return { error: "too_long" };
    keys.add(key);
    if (text.trim()) items.push({ key, kind: kind as Kind, text });
  }
  if (!items.length) return { error: "nothing_to_translate" };
  if (items.length > LIMITS.items) return { error: "too_many" };
  if (items.reduce((n, i) => n + i.text.length, 0) > LIMITS.total) return { error: "too_long" };
  return { to: b.to, items };
}

const NAMES: Record<Lang, string> = { en: "English (United States)", es: "Spanish (neutral Latin American, as used in Florida)" };

export function systemPrompt(to: Lang): string {
  const from: Lang = to === "es" ? "en" : "es";
  return [
    `You translate texts of client proposals for Grand Hill, LLC, a commercial painting and flooring contractor in Florida, from ${NAMES[from]} to ${NAMES[to]}.`,
    "The client signs the proposal, so the translation must say exactly what the original says: do not add, drop, soften or explain anything, and keep the same tone (professional and plain).",
    "Keep unchanged: numbers, amounts, dates, measurements, percentages, product and brand names, color names and codes, addresses, proper names and license numbers.",
    "Use the usual construction trade terms in the target language. Keep line breaks, lists and their order as in the original.",
    "Each item has a kind: title (project title), scope (scope of work), line (one line of the price breakdown), unit (a unit of measure such as sq ft or each; translate it as the usual short unit, e.g. sq ft -> pies² and each -> unidad) or terms (standard terms and conditions).",
    "If an item is already in the target language, return it unchanged.",
    "Return one translation for every item, with the same key.",
  ].join("\n");
}

/** The items as the model reads them. */
export function userContent(req: TranslateRequest): string {
  return JSON.stringify({ items: req.items.map(({ key, kind, text }) => ({ key, kind, text })) });
}

/** JSON schema of the answer (structured output). */
export const ANSWER_SCHEMA = {
  type: "object",
  properties: {
    items: {
      type: "array",
      items: {
        type: "object",
        properties: { key: { type: "string" }, text: { type: "string" } },
        required: ["key", "text"],
        additionalProperties: false,
      },
    },
  },
  required: ["items"],
  additionalProperties: false,
} as const;

/** Checks the model's answer: every key asked for comes back once, with text. */
export function readAnswer(json: string, req: TranslateRequest): Record<string, string> | { error: string } {
  let data: unknown;
  try {
    data = JSON.parse(json);
  } catch {
    return { error: "bad_answer" };
  }
  const items = (data as { items?: unknown })?.items;
  if (!Array.isArray(items)) return { error: "bad_answer" };
  const wanted = new Set(req.items.map((i) => i.key));
  const out: Record<string, string> = {};
  for (const it of items) {
    const key = (it as { key?: unknown })?.key;
    const text = (it as { text?: unknown })?.text;
    if (typeof key !== "string" || typeof text !== "string" || !wanted.has(key) || key in out) return { error: "bad_answer" };
    if (!text.trim()) return { error: "bad_answer" };
    out[key] = text.trim();
  }
  if (Object.keys(out).length !== wanted.size) return { error: "bad_answer" };
  return out;
}
