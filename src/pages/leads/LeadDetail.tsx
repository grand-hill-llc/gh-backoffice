import { useEffect, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { supabase } from "../../lib/supabase";
import {
  ACTIVITY_COLUMNS,
  addDays,
  LEAD_COLUMNS,
  ownerName,
  PICKABLE_STATUSES,
  whatsappHref,
  type Lead,
  type LeadActivity,
  type LeadStatus,
} from "../../lib/leads";
import { formatDate, todayISO } from "../../lib/subcontractors";
import DeleteZone from "../../components/DeleteZone";
import { Facts, mailHref, NoteBlock, Panel, telHref } from "../../components/Panel";
import { AlertCircleIcon } from "../Icons";
import StatusSteps from "../../components/StatusSteps";
import LeadActivityPanel from "./LeadActivityPanel";
import MetaReply from "./MetaReply";
import type { MetaConversation } from "../../lib/metaReplies";
import { FollowUpNote, LeadStatusTag, SourceLabel, useAuthors, useOwners } from "./leadShared";
import { useTableChanges } from "../../lib/realtime";
import { applyChange } from "../../lib/live";
import { useT } from "../../i18n";
import { useAuth } from "../../auth/AuthProvider";

type Msg = { ok: boolean; text: string } | null;

export default function LeadDetail() {
  const { id } = useParams();
  const t = useT();
  const navigate = useNavigate();
  const owners = useOwners();
  const authors = useAuthors();
  // An outside reviewer (0023) works the lead but can't convert or delete it.
  const reviewer = useAuth().profile?.role === "reviewer";
  const [lead, setLead] = useState<Lead | null>(null);
  const [activities, setActivities] = useState<LeadActivity[]>([]);
  const [state, setState] = useState<"loading" | "ready" | "missing" | "error">("loading");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<Msg>(null);
  const [lostReason, setLostReason] = useState("");
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const [chat, setChat] = useState<MetaConversation | null>(null);
  const [reload, setReload] = useState(0);

  useEffect(() => {
    let active = true;
    (async () => {
      const [l, a, c] = await Promise.all([
        supabase.from("leads").select(LEAD_COLUMNS).eq("id", id!).maybeSingle(),
        supabase.from("lead_activities").select(ACTIVITY_COLUMNS).eq("lead_id", id!),
        // Came from a Messenger or Instagram message (migration 0018)? Without the table, nothing to show.
        supabase
          .from("meta_conversations")
          .select("id, channel, name, username, last_message_at")
          .eq("lead_id", id!)
          .order("last_message_at", { ascending: false, nullsFirst: false })
          .limit(1)
          .maybeSingle(),
      ]);
      if (!active) return;
      if (l.error || a.error) return setState("error");
      if (!l.data) return setState("missing");
      const ld = l.data as Lead;
      setLead(ld);
      setLostReason(ld.lost_reason ?? "");
      setActivities((a.data ?? []) as LeadActivity[]);
      setChat(c.data ? (c.data as MetaConversation) : null);
      setState("ready");
    })();
    return () => {
      active = false;
    };
  }, [id, reload]);

  // Live: a message that arrives, a detail filled in by the webhook, a change by someone else.
  const live = state === "ready" && !!id;
  const refetch = () => setReload((n) => n + 1);
  useTableChanges<LeadActivity>("lead_activities", `lead_id=eq.${id}`, (c) => setActivities((list) => applyChange(list, c)), {
    enabled: live,
    onReconnect: refetch,
  });
  useTableChanges<Lead>(
    "leads",
    `id=eq.${id}`,
    (c) => {
      if (c.eventType === "UPDATE") setLead((l) => (l ? { ...l, ...c.new } : l));
      if (c.eventType === "DELETE") setState("missing");
    },
    { enabled: live },
  );
  // A new message moves the 24 h reply window.
  useTableChanges<MetaConversation & { lead_id: string | null }>(
    "meta_conversations",
    `lead_id=eq.${id}`,
    (c) => {
      if (c.eventType === "DELETE") return;
      const row = c.new;
      setChat((cur) => (!cur || cur.id === row.id ? ({ ...(cur ?? {}), ...row } as MetaConversation) : cur));
    },
    { enabled: live },
  );

  /** Saves part of the lead, showing it at once and rolling back if the database refuses. */
  const patch = async (change: Partial<Lead>, okText: string, failText: string) => {
    if (!lead) return false;
    const previous = lead;
    setLead({ ...lead, ...change });
    setBusy(true);
    setMsg(null);
    const { error } = await supabase.from("leads").update(change).eq("id", lead.id);
    setBusy(false);
    if (error) {
      setLead(previous);
      setMsg({ ok: false, text: failText });
      return false;
    }
    setMsg({ ok: true, text: okText });
    return true;
  };

  const setStatus = (status: LeadStatus) => {
    if (!lead || status === lead.status) return;
    // A lead that is no longer open doesn't need a follow-up date.
    const change: Partial<Lead> = status === "lost" ? { status, next_follow_up: null } : { status };
    patch(change, t.leads.stageSaved, t.leads.stageFailed);
  };

  const setFollowUp = (date: string | null) => patch({ next_follow_up: date }, t.leads.followUpSaved, t.leads.followUpFailed);

  const onActivityAdded = async (row: LeadActivity, next: string | null) => {
    setActivities((list) => [...list, row]);
    if (!lead) return;
    const change: Partial<Lead> = {};
    // Talking to a new lead means it has been contacted.
    if (lead.status === "new" && row.kind !== "note") change.status = "contacted";
    if (next) change.next_follow_up = next;
    if (Object.keys(change).length) {
      await patch(change, change.status ? t.leads.autoContacted : t.leads.followUpSaved, t.leads.followUpFailed);
    }
  };

  /** A reply sent from the Messenger / Instagram box: the server already marked a new lead as contacted. */
  const onReplySent = (row: LeadActivity | null) => {
    if (row) setActivities((list) => [...list, row]);
    if (lead?.status === "new") setLead({ ...lead, status: "contacted" });
  };

  const onDelete = async () => {
    setDeleting(true);
    setDeleteError(null);
    const { error } = await supabase.from("leads").delete().eq("id", id!);
    if (error) {
      setDeleting(false);
      setDeleteError(t.leads.deleteFailed);
      return;
    }
    navigate("/leads", { replace: true });
  };

  if (state === "loading") return <p className="gh-muted" role="status">{t.common.loading}</p>;
  if (state !== "ready" || !lead)
    return (
      <>
        <Link className="back-link" to="/leads">← {t.leads.title}</Link>
        <div className="gh-notice is-error" role="alert">
          <AlertCircleIcon />
          <p>{state === "missing" ? t.leads.notFound : t.leads.loadOneFailed}</p>
        </div>
      </>
    );

  const today = todayISO();
  const owner = owners.find((o) => o.id === lead.owner_id);
  const isOpen = lead.status !== "converted" && lead.status !== "lost";
  const wa = whatsappHref(lead.phone);

  return (
    <>
      <Link className="back-link" to="/leads">← {t.leads.title}</Link>

      <header className="page-header detail-header">
        <div className="detail-title-row">
          <h1 className="gh-h2">{lead.name}</h1>
          <div className="detail-actions">
            {isOpen && !reviewer && (
              <Link
                className={`gh-btn gh-btn-sm ${lead.status === "qualified" ? "gh-btn-primary" : "gh-btn-secondary"}`}
                to={`/leads/${lead.id}/convertir`}
              >
                {t.leads.convert}
              </Link>
            )}
            <Link className="gh-btn gh-btn-secondary gh-btn-sm" to={`/leads/${lead.id}/editar`}>{t.common.edit}</Link>
          </div>
        </div>
        <div className="detail-meta">
          {lead.company && <span className="gh-small">{lead.company}</span>}
          <span className="gh-small gh-muted"><SourceLabel source={lead.source} /></span>
          {chat?.channel === "instagram" && chat.username && (
            <a className="gh-small" href={`https://www.instagram.com/${encodeURIComponent(chat.username)}/`} target="_blank" rel="noreferrer">@{chat.username}</a>
          )}
          <span className="gh-small gh-muted">
            {t.leads.owner}: {lead.owner_id ? ownerName(owner) : t.leads.unassigned}
          </span>
        </div>
      </header>

      {lead.status === "converted" ? (
        <section className="status-bar">
          <LeadStatusTag status="converted" />
          <span className="gh-small gh-muted">{t.leads.convertedNote}</span>
          {lead.client_id && <Link className="meta-link" to={`/clientes/${lead.client_id}`}>{t.leads.viewClient}</Link>}
          {lead.bid_id && <Link className="meta-link" to={`/bids/${lead.bid_id}`}>{t.leads.viewBid}</Link>}
        </section>
      ) : (
        <StatusSteps
          id="lead-stage-label"
          label={t.leads.stage}
          steps={PICKABLE_STATUSES.filter((s) => s !== "lost")}
          endings={PICKABLE_STATUSES.filter((s) => s === "lost")}
          value={lead.status}
          labels={t.leads.statuses}
          busy={busy}
          onChange={setStatus}
          message={msg}
        />
      )}

      {lead.status === "lost" && (
        <form
          className="lost-reason"
          onSubmit={(e) => {
            e.preventDefault();
            patch({ lost_reason: lostReason.trim() || null }, t.leads.stageSaved, t.leads.stageFailed);
          }}
        >
          <div className="gh-field">
            <label className="gh-field-label" htmlFor="lost-reason">{t.leads.lostReason}</label>
            <div className="input-row">
              <input
                id="lost-reason"
                className="gh-input"
                placeholder={t.leads.lostReasonPlaceholder}
                value={lostReason}
                onChange={(e) => setLostReason(e.target.value)}
              />
              <button className="gh-btn gh-btn-secondary" type="submit" disabled={busy || lostReason.trim() === (lead.lost_reason ?? "")}>
                {t.leads.saveReason}
              </button>
            </div>
          </div>
        </form>
      )}

      {isOpen && (
        <section className="follow-up-bar" aria-labelledby="follow-up-label">
          <div className="follow-up-main">
            <p className="gh-label" id="follow-up-label">{t.leads.nextFollowUp}</p>
            <p className="follow-up-date">{lead.next_follow_up ? formatDate(lead.next_follow_up, t.locale) : t.leads.noFollowUp}</p>
            <FollowUpNote lead={lead} today={today} />
          </div>
          <div className="follow-up-actions">
            <button className="text-btn" type="button" disabled={busy} onClick={() => setFollowUp(addDays(today, 1))}>{t.leads.quick.tomorrow}</button>
            <button className="text-btn" type="button" disabled={busy} onClick={() => setFollowUp(addDays(today, 3))}>{t.leads.quick.in3}</button>
            <button className="text-btn" type="button" disabled={busy} onClick={() => setFollowUp(addDays(today, 7))}>{t.leads.quick.nextWeek}</button>
            <label className="visually-hidden" htmlFor="follow-up-input">{t.leads.nextFollowUp}</label>
            <input
              id="follow-up-input"
              className="gh-input follow-up-input"
              type="date"
              value={lead.next_follow_up ?? ""}
              disabled={busy}
              onChange={(e) => setFollowUp(e.target.value || null)}
            />
            {lead.next_follow_up && (
              <button className="text-btn" type="button" disabled={busy} onClick={() => setFollowUp(null)}>{t.leads.quick.clear}</button>
            )}
          </div>
        </section>
      )}

      <div className="detail-grid">
        <Panel title={t.leads.details}>
          <Facts
            completeHref={`/leads/${lead.id}/editar`}
            items={[
              { label: t.leads.phone, value: lead.phone, href: telHref(lead.phone) },
              { label: t.leads.email, value: lead.email, href: mailHref(lead.email) },
              { label: t.leads.interest, value: lead.interest },
              { label: t.leads.location, value: lead.location },
              { label: t.leads.createdOn, value: formatDate(lead.created_at, t.locale) },
            ]}
          />
          {wa && (
            <a className="panel-link wa-link" href={wa} target="_blank" rel="noopener noreferrer">
              {t.leads.whatsapp}
            </a>
          )}
          {lead.notes && <NoteBlock title={t.leads.notes} text={lead.notes} />}
          {lead.status === "lost" && lead.lost_reason && <NoteBlock title={t.leads.lostReason} text={lead.lost_reason} />}
        </Panel>

        <LeadActivityPanel
          leadId={lead.id}
          canDelete={!reviewer}
          activities={activities}
          owners={authors}
          composer={chat && <MetaReply conversation={chat} onSent={onReplySent} />}
          onAdded={onActivityAdded}
          onRemoved={(aid) => setActivities((list) => list.filter((x) => x.id !== aid))}
        />
      </div>

      {!reviewer && (
      <DeleteZone
        label={t.leads.deleteLead}
        message={t.leads.deleteConfirm(lead.name)}
        confirmLabel={t.leads.deleteForever}
        busyLabel={t.leads.deleting}
        cancelLabel={t.common.cancel}
        error={deleteError}
        busy={deleting}
        onConfirm={onDelete}
      />
      )}
    </>
  );
}
