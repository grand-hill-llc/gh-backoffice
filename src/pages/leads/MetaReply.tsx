import { useState, type FormEvent } from "react";
import { supabase } from "../../lib/supabase";
import type { LeadActivity } from "../../lib/leads";
import { INBOX_URL, REPLY_LIMIT, replyDeadline, type MetaConversation } from "../../lib/metaReplies";
import { useT } from "../../i18n";

type Props = {
  conversation: MetaConversation;
  /** The reply as it was saved in the lead's history (null if sent but not recorded). */
  onSent: (row: LeadActivity | null) => void;
};

/** Reply box for a lead that came from Messenger or Instagram Direct. */
export default function MetaReply({ conversation, onSent }: Props) {
  const t = useT();
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [closed, setClosed] = useState(false);
  const [askContact, setAskContact] = useState(false);
  const messenger = conversation.channel === "facebook";

  const deadline = closed ? null : replyDeadline(conversation.last_message_at);
  const length = [...text.trim()].length;
  const tooLong = length > REPLY_LIMIT;
  const heading = t.leads.replyTitle[conversation.channel];

  const send = async (e?: FormEvent) => {
    e?.preventDefault();
    if (busy || !text.trim() || tooLong) return;
    setBusy(true);
    setMsg(null);
    const { data, error } = await supabase.functions.invoke("social-publish", {
      body: { action: "reply_message", conversation_id: conversation.id, text, ask_contact: messenger && askContact },
    });
    setBusy(false);
    const r = data as { ok?: boolean; recorded?: boolean; activity?: LeadActivity | null; error?: string } | null;
    if (error || !r) return setMsg({ ok: false, text: t.leads.replyFailed(t.leads.replyErrors.network) });
    if (!r.ok) {
      if (r.error === "reply_window_closed") setClosed(true);
      const errors = { ...t.content.deliveryErrors, ...t.leads.replyErrors } as Record<string, string>;
      return setMsg({ ok: false, text: t.leads.replyFailed(errors[r.error ?? ""] ?? r.error ?? "") });
    }
    setText("");
    setAskContact(false);
    setMsg({ ok: true, text: r.recorded ? t.leads.replySent : t.leads.replySentNotRecorded });
    onSent(r.recorded ? r.activity ?? null : null);
  };

  const when = (d: Date) => d.toLocaleString(t.locale, { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" });

  return (
    <form className="meta-reply" onSubmit={send} noValidate>
      {deadline ? (
        <label className="gh-field-label" htmlFor="meta-reply-text">{heading}</label>
      ) : (
        <p className="gh-field-label">{heading}</p>
      )}

      {deadline ? (
        <>
          <textarea
            id="meta-reply-text"
            className="gh-input gh-textarea"
            rows={3}
            placeholder={t.leads.replyPlaceholder}
            value={text}
            disabled={busy}
            aria-invalid={tooLong}
            aria-describedby="meta-reply-hint"
            onChange={(e) => {
              setText(e.target.value);
              if (msg?.ok) setMsg(null);
            }}
            onKeyDown={(e) => {
              if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) send();
            }}
          />
          {messenger && (
            <label className="gh-check">
              <input type="checkbox" checked={askContact} disabled={busy} onChange={(e) => setAskContact(e.target.checked)} />
              {t.leads.replyAskContact}
            </label>
          )}
          <div className="meta-reply-foot">
            <p className={`gh-small ${tooLong ? "gh-error" : "gh-muted"}`} id="meta-reply-hint">
              {t.leads.replyUntil(when(deadline))} · {length}/{REPLY_LIMIT}
            </p>
            <a className="gh-small" href={INBOX_URL} target="_blank" rel="noreferrer">{t.leads.openInMeta}</a>
            <button className="gh-btn gh-btn-primary gh-btn-sm" type="submit" disabled={busy || !text.trim() || tooLong}>
              {busy ? t.leads.replySending : t.leads.replySend}
            </button>
          </div>
        </>
      ) : (
        <p className="gh-small gh-muted">
          {t.leads.replyClosed}{" "}
          <a href={INBOX_URL} target="_blank" rel="noreferrer">{t.leads.replyInMeta}</a>
        </p>
      )}

      {msg && <p className={`gh-small meta-test-result ${msg.ok ? "is-ok" : "is-error"}`} role="status">{msg.text}</p>}
    </form>
  );
}
