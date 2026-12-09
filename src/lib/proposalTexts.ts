// Texts the client reads in a proposal, in English (what the team writes) and Spanish.
// Mirrors supabase/migrations/0024_proposal_translations.sql: an empty Spanish text falls back
// to the English one.
import type { Lang } from "./prefs";

export type TextKind = "title" | "scope" | "line" | "unit" | "terms";

/** One text of the proposal: where it is stored, its English original and its Spanish version. */
export type ProposalText = {
  /** "title", "scope", "terms", "line:<id>" or "unit:<id>". */
  key: string;
  kind: TextKind;
  en: string;
  es: string;
};

type BidTexts = { title: string; scope: string | null; title_es: string | null; scope_es: string | null };
type LineTexts = { id: string; description: string; unit: string | null; description_es: string | null; unit_es: string | null };

const clean = (s: string | null | undefined) => (s ?? "").trim();

/** Every text with English content, in the order the client reads them. */
export function proposalTexts(bid: BidTexts, lines: LineTexts[], terms: { en: string | null; es: string | null }): ProposalText[] {
  const out: ProposalText[] = [{ key: "title", kind: "title", en: clean(bid.title), es: clean(bid.title_es) }];
  if (clean(bid.scope)) out.push({ key: "scope", kind: "scope", en: clean(bid.scope), es: clean(bid.scope_es) });
  for (const l of lines) {
    out.push({ key: `line:${l.id}`, kind: "line", en: clean(l.description), es: clean(l.description_es) });
    if (clean(l.unit)) out.push({ key: `unit:${l.id}`, kind: "unit", en: clean(l.unit), es: clean(l.unit_es) });
  }
  if (clean(terms.en)) out.push({ key: "terms", kind: "terms", en: clean(terms.en), es: clean(terms.es) });
  return out.filter((t) => t.en);
}

/** The text shown in a proposal in this language. */
export function pick(en: string | null, es: string | null, lang: Lang): string | null {
  if (lang === "es" && clean(es)) return clean(es);
  return clean(en) || null;
}

/** Texts with no Spanish version yet. */
export const missingSpanish = (texts: ProposalText[]) => texts.filter((t) => !t.es);
