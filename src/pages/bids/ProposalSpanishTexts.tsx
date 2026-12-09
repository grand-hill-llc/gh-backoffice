import { useId, useState, type FormEvent } from "react";
import { supabase } from "../../lib/supabase";
import type { ProposalText } from "../../lib/proposalTexts";
import { AlertCircleIcon } from "../Icons";
import { useT } from "../../i18n";
import { functionErrorCode } from "./BidProposalLinks";

/**
 * Spanish versions of the texts the client reads. The team writes bids in English; here they
 * translate them (by hand or with Claude through the translate function), review and save.
 * Terms are company-wide settings, so only a super admin can change them here.
 */
export default function ProposalSpanishTexts({
  bidId,
  texts,
  canEditTerms,
  onCancel,
  onSaved,
}: {
  bidId: string;
  texts: ProposalText[];
  canEditTerms: boolean;
  onCancel: () => void;
  onSaved: (saved: Record<string, string | null>) => void;
}) {
  const t = useT();
  const s = t.proposal.spanish;
  const uid = useId();
  const editable = texts.filter((x) => x.kind !== "terms" || canEditTerms);
  const [draft, setDraft] = useState<Record<string, string>>(() => Object.fromEntries(editable.map((x) => [x.key, x.es])));
  const [busy, setBusy] = useState<"translate" | "save" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [translated, setTranslated] = useState(0);

  const empty = editable.filter((x) => !draft[x.key]?.trim());
  let lineNo = 0;
  const labels = new Map<string, string>();
  for (const x of texts) {
    if (x.kind === "line") lineNo++;
    labels.set(x.key, x.kind === "line" ? s.line(lineNo) : x.kind === "unit" ? s.unit(lineNo) : s.kinds[x.kind]);
  }

  const translate = async () => {
    setBusy("translate");
    setError(null);
    setTranslated(0);
    const { data, error: fnError } = await supabase.functions.invoke("translate", {
      body: { to: "es", items: empty.map((x) => ({ key: x.key, kind: x.kind, text: x.en })) },
    });
    setBusy(null);
    if (fnError || !data?.translations) {
      const code = fnError ? await functionErrorCode(fnError) : null;
      const known: Record<string, string> = {
        missing: s.errors.missing,
        not_configured: s.errors.notConfigured,
        busy: s.errors.busy,
        too_long: s.errors.tooLong,
        too_many: s.errors.tooLong,
        network: s.errors.network,
      };
      setError((code && known[code]) || s.errors.failed);
      return;
    }
    const got = data.translations as Record<string, string>;
    setDraft((d) => {
      const next = { ...d };
      for (const [k, v] of Object.entries(got)) if (k in next && !next[k].trim()) next[k] = v;
      return next;
    });
    setTranslated(Object.keys(got).length);
  };

  const save = async (e: FormEvent) => {
    e.preventDefault();
    setBusy("save");
    setError(null);
    const val = (k: string) => (draft[k] ?? "").trim() || null;
    const changed = editable.filter((x) => (val(x.key) ?? "") !== x.es);
    const has = (k: string) => changed.some((x) => x.key === k);
    const jobs: PromiseLike<{ error: unknown; data: unknown[] | null }>[] = [];

    const bidPatch: Record<string, string | null> = {};
    if (has("title")) bidPatch.title_es = val("title");
    if (has("scope")) bidPatch.scope_es = val("scope");
    if (Object.keys(bidPatch).length) jobs.push(supabase.from("bids").update(bidPatch).eq("id", bidId).select("id"));

    const lineIds = new Set(changed.filter((x) => x.kind === "line" || x.kind === "unit").map((x) => x.key.split(":")[1]));
    for (const id of lineIds) {
      const patch: Record<string, string | null> = {};
      if (has(`line:${id}`)) patch.description_es = val(`line:${id}`);
      if (has(`unit:${id}`)) patch.unit_es = val(`unit:${id}`);
      jobs.push(supabase.from("estimate_lines").update(patch).eq("id", id).eq("bid_id", bidId).select("id"));
    }

    if (has("terms")) {
      jobs.push(supabase.from("app_settings").update({ proposal_terms_es: val("terms") }).eq("id", true).select("id"));
    }

    const results = await Promise.all(jobs);
    setBusy(null);
    // RLS turns a forbidden update into zero rows, not an error.
    if (results.some((r) => r.error || !r.data?.length)) {
      setError(s.errors.saveFailed);
      return;
    }
    onSaved(Object.fromEntries(changed.map((x) => [x.key, val(x.key)])));
  };

  return (
    <form className="upload-form proposal-es-form" onSubmit={save} noValidate>
      <div>
        <h2 className="proposal-es-title">{s.title}</h2>
        <p className="gh-small gh-muted">{s.intro}</p>
      </div>
      <div className="proposal-es-list">
        {editable.map((x) => {
          const long = x.kind === "scope" || x.kind === "terms" || x.en.length > 90;
          const id = `${uid}-${x.key}`;
          return (
            <div key={x.key} className="gh-field">
              <label className="gh-field-label" htmlFor={id}>{labels.get(x.key)}</label>
              <p className="proposal-es-original" id={`${id}-en`} lang="en">{x.en}</p>
              {long ? (
                <textarea
                  id={id}
                  className="gh-input gh-textarea"
                  lang="es"
                  rows={x.kind === "terms" ? 8 : 4}
                  maxLength={x.kind === "scope" ? 10000 : x.kind === "terms" ? 5000 : 1000}
                  value={draft[x.key] ?? ""}
                  onChange={(e) => setDraft((d) => ({ ...d, [x.key]: e.target.value }))}
                  aria-describedby={`${id}-en`}
                />
              ) : (
                <input
                  id={id}
                  className="gh-input"
                  lang="es"
                  maxLength={x.kind === "unit" ? 50 : x.kind === "title" ? 300 : 1000}
                  value={draft[x.key] ?? ""}
                  onChange={(e) => setDraft((d) => ({ ...d, [x.key]: e.target.value }))}
                  aria-describedby={`${id}-en`}
                />
              )}
            </div>
          );
        })}
      </div>
      {!canEditTerms && texts.some((x) => x.kind === "terms") && <p className="gh-small gh-muted">{s.termsInSettings}</p>}
      {error && (
        <div className="gh-notice is-error" role="alert">
          <AlertCircleIcon />
          <p>{error}</p>
        </div>
      )}
      {translated > 0 && !error && (
        <p className="gh-small" role="status">{s.translated(translated)}</p>
      )}
      <div className="form-actions">
        <button className="gh-btn gh-btn-primary gh-btn-sm" type="submit" disabled={busy !== null}>
          {busy === "save" ? s.saving : s.save}
        </button>
        {empty.length > 0 && (
          <button className="gh-btn gh-btn-secondary gh-btn-sm" type="button" onClick={translate} disabled={busy !== null}>
            {busy === "translate" ? s.translating : s.translate(empty.length)}
          </button>
        )}
        <button className="gh-link" type="button" onClick={onCancel} disabled={busy !== null}>{t.common.cancel}</button>
      </div>
    </form>
  );
}
