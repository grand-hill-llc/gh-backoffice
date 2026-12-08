import { useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { supabase } from "../lib/supabase";
import { ownerName } from "../lib/leads";
import { formatDate, todayISO } from "../lib/subcontractors";
import { toCsv } from "../lib/exports";
import { useAuth } from "../auth/AuthProvider";
import { EmptyState, PageHeader, Tag } from "../components/ui";
import { Panel } from "../components/Panel";
import { AlertCircleIcon } from "./Icons";
import { useOwners } from "./leads/leadShared";
import { useT } from "../i18n";

/** Mirrors public.subscribers and public.business_cards (supabase/migrations/0021_card_subscribers.sql). */
type Subscriber = {
  id: string;
  email: string;
  name: string;
  company: string | null;
  card: string | null;
  lead_id: string | null;
  consented_at: string;
  unsubscribed_at: string | null;
};
type Card = { slug: string; person_name: string | null; owner_id: string | null };

type View = "active" | "unsubscribed" | "all";
const VIEWS: View[] = ["active", "unsubscribed", "all"];
const IN_VIEW: Record<View, (s: Subscriber) => boolean> = {
  active: (s) => !s.unsubscribed_at,
  unsubscribed: (s) => !!s.unsubscribed_at,
  all: () => true,
};

function save(name: string, csv: string) {
  const url = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/** Business card signups ("Stay in touch"): the mailing list, its unsubscribes, and who owns each card's leads. */
export default function Subscribers() {
  const t = useT();
  const s = t.subscribers;
  const { profile } = useAuth();
  const owners = useOwners();
  const isSuper = profile?.role === "super_admin";
  const [subs, setSubs] = useState<Subscriber[] | null>(null);
  const [cards, setCards] = useState<Card[]>([]);
  const [error, setError] = useState<"none" | "missing" | "failed">("none");
  const [view, setView] = useState<View>("active");
  const [query, setQuery] = useState("");
  const [card, setCard] = useState("all");
  const [busyId, setBusyId] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [ownerFlash, setOwnerFlash] = useState<{ slug: string; ok: boolean } | null>(null);

  useEffect(() => {
    let active = true;
    (async () => {
      const [r, c] = await Promise.all([
        supabase.from("subscribers").select("id, email, name, company, card, lead_id, consented_at, unsubscribed_at").order("consented_at", { ascending: false }),
        supabase.from("business_cards").select("slug, person_name, owner_id").order("slug"),
      ]);
      if (!active) return;
      const err = r.error ?? c.error;
      if (err) return setError(/schema cache|does not exist|relation/i.test(err.message) ? "missing" : "failed");
      setSubs((r.data ?? []) as Subscriber[]);
      setCards((c.data ?? []) as Card[]);
    })();
    return () => {
      active = false;
    };
  }, []);

  const cardName = (slug: string | null) => {
    if (!slug) return "—";
    const c = cards.find((x) => x.slug === slug);
    return c?.person_name || slug;
  };

  const counts = useMemo(() => {
    const c: Record<View, number> = { active: 0, unsubscribed: 0, all: 0 };
    for (const x of subs ?? []) if (card === "all" || x.card === card) for (const v of VIEWS) if (IN_VIEW[v](x)) c[v] += 1;
    return c;
  }, [subs, card]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return (subs ?? [])
      .filter((x) => IN_VIEW[view](x) && (card === "all" || x.card === card))
      .filter((x) => !q || [x.name, x.email, x.company].filter(Boolean).some((v) => (v as string).toLowerCase().includes(q)));
  }, [subs, view, card, query]);

  const unsubscribe = async (x: Subscriber) => {
    if (!window.confirm(s.unsubscribeConfirm(x.email))) return;
    setBusyId(x.id);
    setNotice(null);
    const when = new Date().toISOString();
    const { error: err } = await supabase.from("subscribers").update({ unsubscribed_at: when }).eq("id", x.id);
    setBusyId(null);
    if (err) return setNotice(s.unsubscribeFailed);
    setSubs((prev) => (prev ?? []).map((y) => (y.id === x.id ? { ...y, unsubscribed_at: when } : y)));
  };

  const download = () => {
    const rows = (subs ?? []).filter((x) => !x.unsubscribed_at).map((x) => [x.name, x.email, x.company, cardName(x.card), x.consented_at.slice(0, 10)]);
    if (!rows.length) return setNotice(s.downloadNone);
    setNotice(null);
    save(`grand-hill-subscribers-${todayISO()}.csv`, toCsv(s.csvHeaders, rows, "excel"));
  };

  const setOwner = async (slug: string, ownerId: string) => {
    setOwnerFlash(null);
    const value = ownerId || null;
    const { data, error: err } = await supabase.from("business_cards").update({ owner_id: value }).eq("slug", slug).select("slug");
    const ok = !err && !!data?.length;
    if (ok) setCards((prev) => prev.map((c) => (c.slug === slug ? { ...c, owner_id: value } : c)));
    setOwnerFlash({ slug, ok });
  };

  return (
    <>
      <div className="page-header-row">
        <PageHeader eyebrow={s.eyebrow} title={s.title} description={s.description} />
        {subs && subs.length > 0 && (
          <button className="gh-btn gh-btn-secondary" type="button" onClick={download}>
            {s.download}
          </button>
        )}
      </div>

      {notice && (
        <div className="gh-notice is-error" role="alert">
          <AlertCircleIcon />
          <p>{notice}</p>
        </div>
      )}

      {error !== "none" ? (
        <div className="gh-notice is-error" role="alert">
          <AlertCircleIcon />
          <p>{error === "missing" ? s.missingTable : s.loadFailed}</p>
        </div>
      ) : !subs ? (
        <p className="gh-muted" role="status">{t.common.loading}</p>
      ) : subs.length === 0 ? (
        <EmptyState title={s.emptyTitle}>{s.emptyBody}</EmptyState>
      ) : (
        <>
          <div className="view-tabs" role="tablist" aria-label={s.title}>
            {VIEWS.map((v) => (
              <button key={v} type="button" role="tab" aria-selected={view === v} className="view-tab" onClick={() => setView(v)}>
                {s.views[v]} <span className="view-count">{counts[v]}</span>
              </button>
            ))}
          </div>

          <div className="toolbar" role="search">
            <div className="gh-field toolbar-search">
              <label className="gh-field-label" htmlFor="sub-search">{s.search}</label>
              <input id="sub-search" className="gh-input" type="search" placeholder={s.searchPlaceholder} value={query} onChange={(e) => setQuery(e.target.value)} />
            </div>
            <div className="gh-field">
              <label className="gh-field-label" htmlFor="sub-card">{s.card}</label>
              <select id="sub-card" className="gh-input gh-select" value={card} onChange={(e) => setCard(e.target.value)}>
                <option value="all">{s.allCards}</option>
                {cards.map((c) => (
                  <option key={c.slug} value={c.slug}>{c.person_name || c.slug}</option>
                ))}
              </select>
            </div>
          </div>

          <p className="gh-small gh-muted list-count" aria-live="polite">{s.count(filtered.length)}</p>

          {filtered.length === 0 ? (
            <EmptyState title={s.noMatchTitle}>{s.noMatchBody}</EmptyState>
          ) : (
            <div className="table-wrap">
              <table className="gh-table subscribers-table">
                <thead>
                  <tr>
                    <th scope="col">{s.colContact}</th>
                    <th scope="col">{s.colCard}</th>
                    <th scope="col">{s.colSince}</th>
                    <th scope="col">{s.colStatus}</th>
                    <th scope="col"><span className="visually-hidden">{s.unsubscribe}</span></th>
                  </tr>
                </thead>
                <tbody>
                  {filtered.map((x) => (
                    <tr key={x.id}>
                      <td className="col-company">
                        {x.name}
                        <span className="cell-sub">
                          {x.company && `${x.company} · `}
                          <a href={`mailto:${x.email}`}>{x.email}</a>
                        </span>
                      </td>
                      <td className="sub-card" data-label={s.colCard}>{cardName(x.card)}</td>
                      <td className="sub-date nowrap" data-label={s.colSince}>{formatDate(x.consented_at, t.locale)}</td>
                      <td className="sub-status">
                        {x.unsubscribed_at ? (
                          <span title={s.unsubscribedOn(formatDate(x.unsubscribed_at, t.locale))}><Tag>{s.unsubscribed}</Tag></span>
                        ) : (
                          <Tag tone="success">{s.active}</Tag>
                        )}
                      </td>
                      <td className="row-actions nowrap">
                        {x.lead_id && <Link className="text-btn" to={`/leads/${x.lead_id}`}>{s.openLead}</Link>}
                        {!x.unsubscribed_at && (
                          <button className="text-btn is-danger" type="button" disabled={busyId === x.id} onClick={() => unsubscribe(x)}>
                            {s.unsubscribe}
                          </button>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </>
      )}

      {error === "none" && cards.length > 0 && (
        <div className="subscribers-cards">
          <Panel title={s.cardsTitle}>
            <p className="gh-small gh-muted">{s.cardsHelp}{!isSuper && ` ${s.cardsReadOnly}`}</p>
            <dl className="facts">
              {cards.map((c) => (
                <div className="fact" key={c.slug}>
                  <dt className="gh-label">
                    <label htmlFor={`owner-${c.slug}`}>{c.person_name || c.slug}</label>
                  </dt>
                  <dd>
                    {isSuper ? (
                      <>
                        <select id={`owner-${c.slug}`} className="gh-input gh-select" value={c.owner_id ?? ""} onChange={(e) => setOwner(c.slug, e.target.value)}>
                          <option value="">{s.noOwner}</option>
                          {owners.map((o) => (
                            <option key={o.id} value={o.id}>{ownerName(o)}</option>
                          ))}
                        </select>
                        {ownerFlash?.slug === c.slug && (
                          <span className={`gh-small ${ownerFlash.ok ? "gh-muted" : "is-danger"}`} role="status">
                            {ownerFlash.ok ? s.ownerSaved : s.ownerFailed}
                          </span>
                        )}
                      </>
                    ) : (
                      <span id={`owner-${c.slug}`}>{c.owner_id ? ownerName(owners.find((o) => o.id === c.owner_id)) : s.noOwner}</span>
                    )}
                  </dd>
                </div>
              ))}
            </dl>
          </Panel>
        </div>
      )}
    </>
  );
}
