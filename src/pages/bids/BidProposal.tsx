import { useEffect, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { supabase } from "../../lib/supabase";
import { ESTIMATE_LINE_COLUMNS, estimateTotals, type EstimateLine } from "../../lib/estimates";
import { todayISO } from "../../lib/subcontractors";
import { usePrefs, type Lang } from "../../lib/prefs";
import ProposalSheet, { type ProposalContent } from "../../components/ProposalSheet";
import { AlertCircleIcon, CheckCircleIcon } from "../Icons";
import { dictFor, useT } from "../../i18n";
import { MailForm, type EmailRow } from "./BidProposalLinks";
import ProposalSpanishTexts from "./ProposalSpanishTexts";
import { missingSpanish, pick, proposalTexts } from "../../lib/proposalTexts";
import { useAuth } from "../../auth/AuthProvider";

type BidRow = {
  id: string;
  title: string;
  location: string | null;
  scope: string | null;
  title_es: string | null;
  scope_es: string | null;
  our_price: number | null;
  client: { name: string; contact_name: string | null; email: string | null; phone: string | null } | null;
};

type ProposalSettings = {
  proposal_show_lines: boolean;
  proposal_validity_days: number;
  proposal_terms: string | null;
  proposal_terms_es: string | null;
  company_address: string | null;
  company_phone: string | null;
  company_email: string | null;
  company_license: string | null;
};

type Line = EstimateLine & { description_es: string | null; unit_es: string | null };

const SETTINGS_COLUMNS =
  "proposal_show_lines, proposal_validity_days, proposal_terms, proposal_terms_es, company_address, company_phone, company_email, company_license";

function addDays(iso: string, days: number): string {
  const [y, m, d] = iso.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d + days)).toISOString().slice(0, 10);
}

export const proposalUrl = (token: string) => `${window.location.origin}/p/${token}`;

/**
 * Client proposal for a bid: preview to print or save as PDF, and the place to create the
 * online link for the client. Staff only. Shows only what the client may see.
 */
export default function BidProposal() {
  const { id } = useParams();
  const ui = useT();
  const { lang: appLang } = usePrefs();
  const [lang, setLang] = useState<Lang>(appLang);
  const [bid, setBid] = useState<BidRow | null>(null);
  const [lines, setLines] = useState<Line[]>([]);
  const [settings, setSettings] = useState<ProposalSettings | null>(null);
  const [showLines, setShowLines] = useState(true);
  const [state, setState] = useState<"loading" | "ready" | "missing" | "failed">("loading");
  const [sharing, setSharing] = useState(false);
  const [shared, setShared] = useState<
    { url: string; id: string; lang: Lang; error?: undefined } | { url?: undefined; error: string } | null
  >(null);
  const [mailing, setMailing] = useState(false);
  const [mailed, setMailed] = useState<EmailRow[]>([]);
  const [copied, setCopied] = useState(false);
  const [editingEs, setEditingEs] = useState(false);
  const { profile } = useAuth();

  useEffect(() => {
    let active = true;
    (async () => {
      const [b, l, s] = await Promise.all([
        supabase.from("bids").select("id, title, location, scope, title_es, scope_es, our_price, client:clients(name, contact_name, email, phone)").eq("id", id!).maybeSingle(),
        supabase.from("estimate_lines").select(`${ESTIMATE_LINE_COLUMNS}, description_es, unit_es`).eq("bid_id", id!).order("position").order("created_at"),
        supabase.from("app_settings").select(SETTINGS_COLUMNS).maybeSingle(),
      ]);
      if (!active) return;
      if (b.error || l.error || s.error) return setState("failed");
      if (!b.data) return setState("missing");
      const cfg = s.data as unknown as ProposalSettings | null;
      setBid(b.data as unknown as BidRow);
      setLines((l.data ?? []) as unknown as Line[]);
      setSettings(cfg);
      setShowLines(cfg?.proposal_show_lines ?? true);
      setState("ready");
    })();
    return () => {
      active = false;
    };
  }, [id]);

  useEffect(() => {
    if (bid) document.title = `${dictFor(lang).proposal.title} · ${bid.title}`;
    return () => {
      document.title = "Grand Hill · Back Office";
    };
  }, [bid, lang]);

  // A different language or layout is a different proposal: the link shown no longer matches it.
  useEffect(() => {
    setShared(null);
    setCopied(false);
    setMailing(false);
    setMailed([]);
    setEditingEs(false);
  }, [lang, showLines]);

  if (state === "loading") return <p className="gh-muted proposal-status" role="status">{ui.common.loading}</p>;
  if (state !== "ready" || !bid)
    return (
      <div className="proposal-status">
        <Link className="back-link" to={`/bids/${id}`}>← {ui.proposal.back}</Link>
        <div className="gh-notice is-error" role="alert">
          <AlertCircleIcon />
          <p>{state === "missing" ? ui.proposal.notFound : ui.proposal.loadFailed}</p>
        </div>
      </div>
    );

  const today = todayISO();
  const total = lines.length ? estimateTotals(lines).price : bid.our_price !== null ? Number(bid.our_price) : null;
  const content: ProposalContent = {
    version: 1,
    reference: bid.id.slice(0, 8).toUpperCase(),
    date: today,
    valid_until: addDays(today, settings?.proposal_validity_days ?? 30),
    company: {
      address: settings?.company_address ?? null,
      phone: settings?.company_phone ?? null,
      email: settings?.company_email ?? null,
      license: settings?.company_license ?? null,
    },
    client: {
      name: bid.client?.name ?? null,
      contact: bid.client ? ([bid.client.contact_name, bid.client.email, bid.client.phone].filter(Boolean) as string[]) : [],
    },
    project: { title: pick(bid.title, bid.title_es, lang) ?? bid.title, location: bid.location },
    scope: pick(bid.scope, bid.scope_es, lang),
    lines:
      showLines && lines.length
        ? lines.map((l) => ({
            description: pick(l.description, l.description_es, lang) ?? l.description,
            quantity: Number(l.quantity),
            unit: pick(l.unit, l.unit_es, lang),
            amount: Number(l.price_amount),
          }))
        : null,
    total,
    terms: pick(settings?.proposal_terms ?? null, settings?.proposal_terms_es ?? null, lang),
  };

  const texts = proposalTexts(bid, showLines ? lines : [], { en: settings?.proposal_terms ?? null, es: settings?.proposal_terms_es ?? null });
  const missing = lang === "es" ? missingSpanish(texts) : [];
  const es = ui.proposal.spanish;

  const applySaved = (saved: Record<string, string | null>) => {
    setBid((b) => (b ? { ...b, ...("title" in saved && { title_es: saved.title }), ...("scope" in saved && { scope_es: saved.scope }) } : b));
    setLines((ls) =>
      ls.map((l) => ({
        ...l,
        ...(`line:${l.id}` in saved && { description_es: saved[`line:${l.id}`] }),
        ...(`unit:${l.id}` in saved && { unit_es: saved[`unit:${l.id}`] }),
      })),
    );
    if ("terms" in saved) setSettings((c) => (c ? { ...c, proposal_terms_es: saved.terms } : c));
    setEditingEs(false);
    setShared(null);
  };

  const createLink = async () => {
    setSharing(true);
    setShared(null);
    setCopied(false);
    setMailing(false);
    setMailed([]);
    const { data, error } = await supabase
      .from("proposal_links")
      .insert({ bid_id: bid.id, lang, content, total, valid_until: content.valid_until })
      .select("id, token, lang")
      .single();
    setSharing(false);
    if (error || !data) {
      setShared({ error: /schema cache|does not exist|relation/i.test(error?.message ?? "") ? ui.proposal.linkMissingTable : ui.proposal.linkFailed });
      return;
    }
    const row = data as { id: string; token: string; lang: Lang };
    setShared({ url: proposalUrl(row.token), id: row.id, lang: row.lang });
  };

  const copy = async (url: string) => {
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
    } catch {
      setCopied(false);
    }
  };

  return (
    <div className="proposal-page">
      <div className="proposal-toolbar">
        <Link className="back-link" to={`/bids/${bid.id}`}>← {ui.proposal.back}</Link>
        <div className="proposal-controls">
          <div className="segmented" role="group" aria-label={ui.proposal.language}>
            {(["en", "es"] as Lang[]).map((l) => (
              <button key={l} type="button" aria-pressed={lang === l} onClick={() => setLang(l)}>
                {ui.prefs.langs[l]}
              </button>
            ))}
          </div>
          {lines.length > 0 && (
            <div className="segmented" role="group" aria-label={ui.proposal.showLines}>
              <button type="button" aria-pressed={showLines} onClick={() => setShowLines(true)}>{ui.proposal.showLinesOn}</button>
              <button type="button" aria-pressed={!showLines} onClick={() => setShowLines(false)}>{ui.proposal.showLinesOff}</button>
            </div>
          )}
          <div className="proposal-actions">
            <button className="gh-btn gh-btn-secondary gh-btn-sm" type="button" onClick={() => window.print()} disabled={total === null}>
              {ui.proposal.print}
            </button>
            <button className="gh-btn gh-btn-primary gh-btn-sm" type="button" onClick={createLink} disabled={total === null || sharing}>
              {sharing ? ui.proposal.creatingLink : ui.proposal.createLink}
            </button>
          </div>
        </div>
        {total === null ? (
          <div className="gh-notice is-error" role="alert">
            <AlertCircleIcon />
            <p>{ui.proposal.noPrice}</p>
          </div>
        ) : shared?.url ? (
          <div className="gh-notice is-success proposal-link-box" role="status">
            <CheckCircleIcon />
            <div>
              <p>{ui.proposal.linkReady}</p>
              <div className="proposal-link-row">
                <input className="gh-input" readOnly value={shared.url} onFocus={(e) => e.target.select()} aria-label={ui.proposal.linkLabel} />
                <button className="gh-btn gh-btn-secondary gh-btn-sm" type="button" onClick={() => copy(shared.url)}>
                  {copied ? ui.proposal.copied : ui.proposal.copy}
                </button>
                {!mailing && (
                  <button className="gh-btn gh-btn-secondary gh-btn-sm" type="button" onClick={() => setMailing(true)}>
                    {ui.proposalLinks.mail.send}
                  </button>
                )}
              </div>
              {mailed.map((m) => (
                <p key={m.id} className="gh-small">
                  <strong>{ui.proposal.mailedTo(m.recipient)}</strong>
                  {m.cc.length > 0 && <span> {ui.proposalLinks.mail.ccLine(m.cc.join(", "))}.</span>}
                </p>
              ))}
              <p className="gh-small">{ui.proposal.linkHelp}</p>
            </div>
          </div>
        ) : shared?.error ? (
          <div className="gh-notice is-error" role="alert">
            <AlertCircleIcon />
            <p>{shared.error}</p>
          </div>
        ) : (
          <p className="gh-small gh-muted">{ui.proposal.printHint}</p>
        )}
      </div>

      {lang === "es" && !editingEs && total !== null && (
        <div className="proposal-es">
          {missing.length > 0 ? (
            <div className="gh-notice is-warning" role="status">
              <AlertCircleIcon />
              <div>
                <p>{es.missing(missing.length)}</p>
                <button className="gh-btn gh-btn-secondary gh-btn-sm" type="button" onClick={() => setEditingEs(true)}>{es.review}</button>
              </div>
            </div>
          ) : (
            <p className="gh-small gh-muted">
              {es.ready}{" "}
              <button className="text-btn" type="button" onClick={() => setEditingEs(true)}>{es.edit}</button>
            </p>
          )}
        </div>
      )}

      {lang === "es" && editingEs && (
        <div className="proposal-es">
          <ProposalSpanishTexts
            bidId={bid.id}
            texts={texts}
            canEditTerms={profile?.role === "super_admin"}
            onCancel={() => setEditingEs(false)}
            onSaved={applySaved}
          />
        </div>
      )}

      {shared?.url && mailing && (
        <div className="proposal-mail">
          <MailForm
            row={{ id: shared.id, lang: shared.lang }}
            bidTitle={bid.title}
            client={bid.client ? { contact_name: bid.client.contact_name, email: bid.client.email } : null}
            onCancel={() => setMailing(false)}
            onSent={(m) => {
              setMailing(false);
              setMailed((list) => [...list, m]);
            }}
          />
        </div>
      )}

      <ProposalSheet content={content} lang={lang} />
    </div>
  );
}
