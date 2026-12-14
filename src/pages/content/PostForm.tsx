import { useEffect, useMemo, useState, type FormEvent } from "react";
import { Link, useLocation, useNavigate, useParams, useSearchParams } from "react-router-dom";
import { supabase } from "../../lib/supabase";
import {
  AUTO_CHANNELS,
  CAPTION_LIMITS,
  CHANNELS,
  DELIVERY_COLUMNS,
  deliveryErrorKey,
  isoToLocal,
  isVideo,
  localToIso,
  MEDIA_BUCKET,
  MEDIA_MAX_BYTES,
  MEDIA_TYPES,
  mediaPathFor,
  POST_COLUMNS,
  postWarnings,
  type Channel,
  type Delivery,
  type PostMedia,
  type PostStatus,
  type PostWarning,
  type SocialPost,
} from "../../lib/social";
import { ownerName } from "../../lib/leads";
import { fileNameOf } from "../../lib/subcontractors";
import { useAuth } from "../../auth/AuthProvider";
import { PageHeader } from "../../components/ui";
import DeleteZone from "../../components/DeleteZone";
import { AlertCircleIcon, CheckCircleIcon } from "../Icons";
import { useT, type Dict } from "../../i18n";
import { PostStatusTag } from "./contentShared";
import MediaViewer from "./MediaViewer";
import { makeThumbnail, thumbPathFor } from "../../lib/thumbnail";

type Values = { title: string; body: string; channels: Channel[]; when: string; notes: string; published_url: string };
type Item =
  | { key: string; kind: "saved"; row: PostMedia; url: string | null; mime: string }
  | { key: string; kind: "new"; file: File; url: string; mime: string };
type Person = { id: string; full_name: string | null; email: string | null };

const URL_RE = /^https?:\/\/\S+$/i;

function warningText(w: PostWarning, c: Dict["content"]): string {
  switch (w.kind) {
    case "tooLong":
      return c.warnings.tooLong(c.channels[w.channel], w.limit);
    case "instagramTooMany":
      return c.warnings.instagramTooMany(w.max);
    default:
      return c.warnings[w.kind];
  }
}

/** Create (/contenido/nuevo) and edit (/contenido/:id) a post, and move it through its statuses.
 *  Keyed by id so going from one post to another (e.g. after duplicating) starts clean. */
export default function PostForm() {
  const { id } = useParams();
  return <PostEditor key={id ?? "new"} />;
}

function PostEditor() {
  const { id } = useParams();
  const editing = !!id;
  const t = useT();
  const c = t.content;
  const navigate = useNavigate();
  const location = useLocation();
  const [params] = useSearchParams();
  const { profile } = useAuth();
  const isSuper = profile?.role === "super_admin";

  const startDay = /^\d{4}-\d{2}-\d{2}$/.test(params.get("fecha") ?? "") ? params.get("fecha") : null;
  const empty: Values = { title: "", body: "", channels: [], when: startDay ? `${startDay}T10:00` : "", notes: "", published_url: "" };
  const [values, setValues] = useState<Values>(empty);
  const [post, setPost] = useState<SocialPost | null>(null);
  const [items, setItems] = useState<Item[]>([]);
  const [viewing, setViewing] = useState<number | null>(null);
  const [removed, setRemoved] = useState<PostMedia[]>([]);
  const [people, setPeople] = useState<Person[]>([]);
  const [approvalOn, setApprovalOn] = useState(false);
  const [autoOn, setAutoOn] = useState(false);
  const [deliveries, setDeliveries] = useState<Delivery[]>([]);
  const [publishing, setPublishing] = useState(false);
  const [loading, setLoading] = useState(editing);
  const [loadFailed, setLoadFailed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [fileErrors, setFileErrors] = useState<string[]>([]);
  const [message, setMessage] = useState<string | null>((location.state as { message?: string } | null)?.message ?? null);
  const [touched, setTouched] = useState<"none" | "draft" | "schedule">("none");
  const [panel, setPanel] = useState<"none" | "sendBack" | "publish">("none");
  const [note, setNote] = useState("");
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  // Small cover kept after publishing, when the media is deleted (0025). coverPath: what it was made from.
  const [thumbUrl, setThumbUrl] = useState<string | null>(null);
  const [coverPath, setCoverPath] = useState<string | null>(null);

  /** Makes the cover's thumbnail, uploads it and points the post at it; the old one is removed. */
  async function saveThumbnail(p: SocialPost, url: string, mime: string): Promise<{ path: string; url: string } | null> {
    const blob = await makeThumbnail(url, mime);
    if (!blob) return null;
    const path = thumbPathFor(p.id);
    const up = await supabase.storage.from(MEDIA_BUCKET).upload(path, blob, { contentType: "image/jpeg" });
    if (up.error) return null;
    const upd = await supabase.from("social_posts").update({ thumb_path: path }).eq("id", p.id);
    if (upd.error) {
      await supabase.storage.from(MEDIA_BUCKET).remove([path]);
      return null;
    }
    if (p.thumb_path) await supabase.storage.from(MEDIA_BUCKET).remove([p.thumb_path]);
    return { path, url: URL.createObjectURL(blob) };
  }

  useEffect(() => {
    // "*" so a column from a migration not applied yet doesn't break the page.
    supabase
      .from("app_settings")
      .select("*")
      .maybeSingle()
      .then(({ data }) => {
        const s = data as { posts_require_approval?: boolean; meta_autopublish?: boolean } | null;
        setApprovalOn(!!s?.posts_require_approval);
        setAutoOn(!!s?.meta_autopublish);
      });
  }, []);

  useEffect(() => {
    if (!id) return;
    let active = true;
    (async () => {
      const [p, m, d] = await Promise.all([
        supabase.from("social_posts").select(POST_COLUMNS).eq("id", id).maybeSingle(),
        supabase.from("social_post_media").select("id, post_id, position, path, mime_type, size_bytes").eq("post_id", id).order("position"),
        supabase.from("social_deliveries").select(DELIVERY_COLUMNS).eq("post_id", id),
      ]);
      if (!active) return;
      setLoading(false);
      if (p.error || !p.data) return setLoadFailed(true);
      const row = p.data as SocialPost;
      const media = (m.data ?? []) as PostMedia[];
      setPost(row);
      setDeliveries((d.data ?? []) as Delivery[]);
      setValues({
        title: row.title,
        body: row.body,
        channels: row.channels,
        when: row.scheduled_at ? isoToLocal(row.scheduled_at) : "",
        notes: row.notes ?? "",
        published_url: row.published_url ?? "",
      });
      setRemoved([]);
      const signed = media.length ? (await supabase.storage.from(MEDIA_BUCKET).createSignedUrls(media.map((x) => x.path), 3600)).data ?? [] : [];
      if (!active) return;
      setItems(media.map((r, i) => ({ key: r.id, kind: "saved", row: r, url: signed[i]?.signedUrl ?? null, mime: r.mime_type })));
      if (row.thumb_path) {
        const th = await supabase.storage.from(MEDIA_BUCKET).createSignedUrl(row.thumb_path, 3600);
        if (active) setThumbUrl(th.data?.signedUrl ?? null);
        if (active) setCoverPath(media[0]?.path ?? null);
      } else if (media[0] && signed[0]?.signedUrl) {
        // Posts saved before thumbnails existed get one when opened.
        const made = await saveThumbnail(row, signed[0].signedUrl, media[0].mime_type);
        if (!active || !made) return;
        setPost((p) => (p ? { ...p, thumb_path: made.path } : p));
        setThumbUrl(made.url);
        setCoverPath(media[0].path);
      }
    })();
    return () => {
      active = false;
    };
  }, [id]);

  // Names for "created by" and "sent back by", fetched when a new person appears.
  const creator = post?.created_by ?? null;
  const reviewer = post?.reviewed_by ?? null;
  useEffect(() => {
    const ids = [creator, reviewer].filter((x): x is string => !!x && !people.some((p) => p.id === x));
    if (!ids.length) return;
    supabase
      .from("profiles")
      .select("id, full_name, email")
      .in("id", ids)
      .then(({ data }) => setPeople((p) => [...p, ...((data ?? []) as Person[]).filter((x) => !p.some((y) => y.id === x.id))]));
  }, [creator, reviewer, people]);

  const set = <K extends keyof Values>(key: K, value: Values[K]) => setValues((v) => ({ ...v, [key]: value }));
  const toggleChannel = (ch: Channel) =>
    setValues((v) => ({ ...v, channels: v.channels.includes(ch) ? v.channels.filter((x) => x !== ch) : CHANNELS.filter((x) => x === ch || v.channels.includes(x)) }));

  const status: PostStatus = post?.status ?? "draft";
  const needsApproval = approvalOn && !isSuper;
  const savedChannels = post?.channels ?? [];
  const hasAuto = savedChannels.some((ch) => AUTO_CHANNELS.includes(ch));
  const hasManual = savedChannels.some((ch) => !AUTO_CHANNELS.includes(ch));
  const canPublishNow = autoOn && hasAuto && status === "scheduled";
  const deliveryError = (e: string | null) => {
    const key = deliveryErrorKey(e);
    return key && key in c.deliveryErrors ? c.deliveryErrors[key as keyof typeof c.deliveryErrors] : e ?? "";
  };

  /** Asks the publishing function to post it now on Facebook and Instagram (also retries failures). */
  const publishNow = async () => {
    if (!post) return;
    setError(null);
    setMessage(null);
    setPublishing(true);
    const { data, error: fnError } = await supabase.functions.invoke("social-publish", { body: { post_id: post.id } });
    let code: string | null = (data as { error?: string } | null)?.error ?? null;
    if (fnError) {
      const ctx = (fnError as { context?: Response }).context;
      code = ctx && typeof ctx.json === "function" ? ((await ctx.json().catch(() => null)) as { error?: string } | null)?.error ?? null : null;
    }
    const [p, d] = await Promise.all([
      supabase.from("social_posts").select(POST_COLUMNS).eq("id", post.id).single(),
      supabase.from("social_deliveries").select(DELIVERY_COLUMNS).eq("post_id", post.id),
    ]);
    setPublishing(false);
    if (p.data) setPost(p.data as SocialPost);
    setDeliveries((d.data ?? []) as Delivery[]);
    if (fnError || code) setError(code ? deliveryError(code) : c.publishNowFailed);
  };
  const scheduledAt = values.when ? localToIso(values.when) : null;
  const warnings = useMemo(
    () => postWarnings({ body: values.body, channels: values.channels, scheduled_at: scheduledAt, status }, items.map((i) => ({ mime_type: i.mime }))),
    [values.body, values.channels, scheduledAt, status, items],
  );
  const length = [...values.body].length;

  const titleError = touched !== "none" && !values.title.trim() ? c.titleRequired : null;
  const channelsError = touched === "schedule" && values.channels.length === 0 ? c.networksRequired : null;
  const whenError = touched === "schedule" && !values.when && status !== "published" ? c.whenRequired : null;
  const urlError = values.published_url.trim() && !URL_RE.test(values.published_url.trim()) ? c.urlInvalid : null;

  const addFiles = (files: FileList | null) => {
    if (!files) return;
    const errs: string[] = [];
    const add: Item[] = [];
    for (const f of Array.from(files)) {
      if (!MEDIA_TYPES.includes(f.type)) errs.push(c.mediaBadType(f.name));
      else if (f.size > MEDIA_MAX_BYTES) errs.push(c.mediaTooBig(f.name));
      else add.push({ key: crypto.randomUUID(), kind: "new", file: f, url: URL.createObjectURL(f), mime: f.type });
    }
    setFileErrors(errs);
    setItems((x) => [...x, ...add]);
  };
  const move = (i: number, by: number) =>
    setItems((x) => {
      const next = [...x];
      [next[i], next[i + by]] = [next[i + by], next[i]];
      return next;
    });
  const remove = (i: number) =>
    setItems((x) => {
      const it = x[i];
      if (it.kind === "saved") setRemoved((r) => [...r, it.row]);
      else URL.revokeObjectURL(it.url);
      return x.filter((_, j) => j !== i);
    });

  /** Saves the post (and its files) with the status asked for; the database may turn "scheduled" into "pending". */
  const save = async (target: PostStatus, extra: { review_note?: string } = {}) => {
    setError(null);
    setMessage(null);
    const scheduling = target === "scheduled" || target === "pending";
    setTouched(scheduling || target === "published" ? "schedule" : "draft");
    if (!values.title.trim()) return;
    if ((scheduling || target === "published") && values.channels.length === 0) return;
    if (scheduling && !values.when) return;
    if (urlError) return;

    const blank = (v: string) => (v.trim() ? v.trim() : null);
    const payload: Record<string, unknown> = {
      title: values.title.trim(),
      body: values.body,
      channels: values.channels,
      scheduled_at: scheduledAt,
      notes: blank(values.notes),
      status: target,
      published_url: target === "published" ? blank(values.published_url) : null,
      ...extra,
    };
    setBusy(true);
    const res = editing
      ? await supabase.from("social_posts").update(payload).eq("id", id!).select(POST_COLUMNS).single()
      : await supabase.from("social_posts").insert(payload).select(POST_COLUMNS).single();
    if (res.error || !res.data) {
      setBusy(false);
      return setError(/aprobaci/i.test(res.error?.message ?? "") ? c.needsApproval : c.saveFailed);
    }
    const saved = res.data as SocialPost;

    // Files: removals, uploads, then the order.
    let mediaOk = true;
    if (removed.length) {
      const del = await supabase.from("social_post_media").delete().in("id", removed.map((r) => r.id));
      if (del.error) mediaOk = false;
      else await supabase.storage.from(MEDIA_BUCKET).remove(removed.map((r) => r.path));
    }
    const finalItems: Item[] = [];
    for (const it of items) {
      if (it.kind === "saved") {
        finalItems.push(it);
        continue;
      }
      const path = mediaPathFor(saved.id, it.file.name);
      const up = await supabase.storage.from(MEDIA_BUCKET).upload(path, it.file, { contentType: it.file.type });
      if (up.error) {
        mediaOk = false;
        continue;
      }
      const ins = await supabase
        .from("social_post_media")
        .insert({ post_id: saved.id, path, mime_type: it.file.type, size_bytes: it.file.size, position: finalItems.length })
        .select("id, post_id, position, path, mime_type, size_bytes")
        .single();
      if (ins.error || !ins.data) {
        mediaOk = false;
        await supabase.storage.from(MEDIA_BUCKET).remove([path]);
        continue;
      }
      finalItems.push({ key: ins.data.id, kind: "saved", row: ins.data as PostMedia, url: it.url, mime: it.mime });
    }
    for (const [pos, it] of finalItems.entries()) {
      if (it.kind === "saved" && it.row.position !== pos) {
        const r = await supabase.from("social_post_media").update({ position: pos }).eq("id", it.row.id);
        if (r.error) mediaOk = false;
        else it.row = { ...it.row, position: pos };
      }
    }

    // The cover changed (or never had a thumbnail): make a new one. A failure only costs the preview.
    const cover = finalItems[0];
    if (cover && cover.kind === "saved" && cover.url && (cover.row.path !== coverPath || !saved.thumb_path)) {
      const made = await saveThumbnail(saved, cover.url, cover.mime);
      if (made) {
        setThumbUrl(made.url);
        setCoverPath(cover.row.path);
      }
    }

    // New media can send a scheduled post back to approval: read the final status.
    const final = (await supabase.from("social_posts").select(POST_COLUMNS).eq("id", saved.id).single()).data as SocialPost | null;
    const result = final ?? saved;
    setBusy(false);

    const msg =
      target === "published"
        ? c.publishedMsg
        : result.status === "pending" && status !== "pending"
          ? c.submittedMsg
          : target === "scheduled" && result.status === "scheduled" && status === "pending"
            ? c.approvedMsg
            : target === "scheduled" && result.status === "scheduled" && status !== "scheduled"
              ? c.scheduledMsg
              : target === "draft" && extra.review_note
                ? c.sentBackMsg
                : target === "draft" && status !== "draft"
                  ? c.draftMsg
                  : c.saved;

    if (!editing) return navigate(`/contenido/${saved.id}`, { replace: true, state: { message: mediaOk ? msg : null, mediaError: !mediaOk } });
    setPost(result);
    setItems(finalItems);
    setRemoved([]);
    setPanel("none");
    setNote("");
    setTouched("none");
    if (mediaOk) setMessage(msg);
    else setError(c.mediaFailed);
  };

  useEffect(() => {
    if ((location.state as { mediaError?: boolean } | null)?.mediaError) setError(c.mediaFailed);
  }, [location.state, c.mediaFailed]);

  const onSubmit = (e: FormEvent) => {
    e.preventDefault();
    save(editing ? status : "draft");
  };

  /** New draft with the same copy, networks, notes and files; no date, so nothing goes out by itself. */
  const [duplicating, setDuplicating] = useState(false);
  const duplicate = async () => {
    if (!post) return;
    setError(null);
    setMessage(null);
    setDuplicating(true);
    const ins = await supabase
      .from("social_posts")
      .insert({ title: c.copyTitle(post.title).slice(0, 200), body: post.body, channels: post.channels, notes: post.notes, status: "draft", scheduled_at: null })
      .select("id")
      .single();
    if (ins.error || !ins.data) {
      setDuplicating(false);
      return setError(c.duplicateFailed);
    }
    const newId = ins.data.id as string;
    let mediaOk = true;
    const saved = items.filter((i): i is Extract<Item, { kind: "saved" }> => i.kind === "saved");
    for (const [pos, it] of saved.entries()) {
      const path = mediaPathFor(newId, fileNameOf(it.row.path));
      const cp = await supabase.storage.from(MEDIA_BUCKET).copy(it.row.path, path);
      if (cp.error) {
        mediaOk = false;
        continue;
      }
      const row = await supabase
        .from("social_post_media")
        .insert({ post_id: newId, path, mime_type: it.row.mime_type, size_bytes: it.row.size_bytes, position: pos });
      if (row.error) {
        mediaOk = false;
        await supabase.storage.from(MEDIA_BUCKET).remove([path]);
      }
    }
    setDuplicating(false);
    navigate(`/contenido/${newId}`, { state: { message: mediaOk ? c.duplicated : null, mediaError: !mediaOk } });
  };

  const onDelete = async () => {
    setDeleting(true);
    setDeleteError(null);
    const paths = [
      ...items.filter((i) => i.kind === "saved").map((i) => (i as Extract<Item, { kind: "saved" }>).row.path),
      ...removed.map((r) => r.path),
      ...(post?.thumb_path ? [post.thumb_path] : []),
    ];
    const { error } = await supabase.from("social_posts").delete().eq("id", id!);
    if (error) {
      setDeleting(false);
      return setDeleteError(c.deleteFailed);
    }
    if (paths.length) await supabase.storage.from(MEDIA_BUCKET).remove(paths);
    navigate("/contenido", { replace: true });
  };

  const person = (uid: string | null) => ownerName(people.find((p) => p.id === uid));
  const formatAt = (iso: string) =>
    new Date(iso).toLocaleString(t.locale, { timeZone: "America/New_York", day: "numeric", month: "short", year: "numeric", hour: "numeric", minute: "2-digit" });

  if (loading) return <p className="gh-muted" role="status">{t.common.loading}</p>;
  if (loadFailed)
    return (
      <div className="gh-notice is-error" role="alert">
        <AlertCircleIcon />
        <p>
          {c.notFound} <Link to="/contenido">{c.title}</Link>
        </p>
      </div>
    );

  const scheduleLabel = needsApproval ? c.submit : c.schedule;

  return (
    <>
      <Link className="back-link" to="/contenido">← {c.back}</Link>
      <div className="detail-header post-header">
        <div className="detail-title-row">
          <PageHeader title={editing ? post?.title || c.editTitle : c.newTitle} />
          {post && (
            <div className="detail-actions">
              <button className="gh-btn gh-btn-secondary gh-btn-sm" type="button" onClick={duplicate} disabled={duplicating || busy}>
                {duplicating ? c.duplicating : c.duplicate}
              </button>
            </div>
          )}
        </div>
        {post && (
          <div className="detail-meta">
            <PostStatusTag status={post.status} />
            {post.status === "published" && post.published_at && <span className="gh-small gh-muted">{c.publishedOn(formatAt(post.published_at))}</span>}
            {post.published_url && (
              <a className="gh-small" href={post.published_url} target="_blank" rel="noreferrer">{c.viewPost}</a>
            )}
            {post.created_by && <span className="gh-small gh-muted">{c.by(person(post.created_by))}</span>}
          </div>
        )}
      </div>

      {post?.review_note && post.status !== "scheduled" && post.status !== "published" && (
        <div className="gh-notice is-warning" role="note">
          <AlertCircleIcon />
          <p>
            <strong>{c.reviewNote(person(post.reviewed_by))}:</strong> {post.review_note}
          </p>
        </div>
      )}

      {deliveries.length > 0 && post && (
        <section className="panel deliveries" aria-labelledby="deliveries-title">
          <div className="panel-head">
            <h2 className="gh-label panel-title" id="deliveries-title">{c.deliveriesTitle}</h2>
          </div>
          <ul className="delivery-list">
            {post.channels.map((ch) => {
              const d = deliveries.find((x) => x.channel === ch);
              return (
                <li key={ch} className={`delivery is-${d?.status ?? "manual"}`}>
                  <span className="delivery-channel">{c.channels[ch]}</span>
                  <span className="delivery-state">
                    {d ? c.deliveryStatus[d.status] : AUTO_CHANNELS.includes(ch) ? "—" : c.manualChannel}
                    {d?.status === "published" && d.permalink && (
                      <>
                        {" · "}
                        <a href={d.permalink} target="_blank" rel="noreferrer">{c.viewPost}</a>
                      </>
                    )}
                  </span>
                  {d?.status === "failed" && <span className="delivery-error">{deliveryError(d.error)}</span>}
                  {d?.status === "failed" && status === "scheduled" && (
                    <button className="gh-link delivery-retry" type="button" disabled={publishing} onClick={publishNow}>
                      {publishing ? c.publishingNow : c.retry}
                    </button>
                  )}
                </li>
              );
            })}
          </ul>
        </section>
      )}

      <form className="gh-form panel-form" onSubmit={onSubmit} noValidate>
        <fieldset className="form-section">
          <legend className="gh-label">{c.sectionContent}</legend>
          <div className={`gh-field${titleError ? " is-error" : ""}`}>
            <label className="gh-field-label" htmlFor="post-title">{c.postTitle}</label>
            <input
              id="post-title"
              className="gh-input"
              autoFocus={!editing}
              autoComplete="off"
              maxLength={200}
              value={values.title}
              onChange={(e) => set("title", e.target.value)}
              aria-invalid={!!titleError}
              aria-describedby={titleError ? "post-title-error" : "post-title-help"}
            />
            {titleError ? <p className="gh-error" id="post-title-error">{titleError}</p> : <p className="gh-help" id="post-title-help">{c.postTitleHelp}</p>}
          </div>

          <div className={`gh-field${channelsError ? " is-error" : ""}`} role="group" aria-labelledby="post-networks-label">
            <span className="gh-field-label" id="post-networks-label">{c.networks}</span>
            <div className="chip-group">
              {CHANNELS.map((ch) => (
                <button key={ch} type="button" className="chip" aria-pressed={values.channels.includes(ch)} onClick={() => toggleChannel(ch)}>
                  {c.channels[ch]}
                </button>
              ))}
            </div>
            {channelsError && <p className="gh-error">{channelsError}</p>}
          </div>

          <div className="gh-field">
            <label className="gh-field-label" htmlFor="post-body">{c.body}</label>
            <textarea
              id="post-body"
              className="gh-input gh-textarea"
              rows={7}
              placeholder={c.bodyPlaceholder}
              value={values.body}
              onChange={(e) => set("body", e.target.value)}
              aria-describedby="post-body-counters"
            />
            <p className="post-counters gh-small" id="post-body-counters" aria-live="polite">
              {values.channels
                .filter((ch) => ch !== "facebook")
                .map((ch) => (
                  <span key={ch} className={length > CAPTION_LIMITS[ch] ? "is-over" : undefined}>
                    {c.channels[ch]} {c.counter(length, CAPTION_LIMITS[ch])}
                  </span>
                ))}
            </p>
          </div>
        </fieldset>

        <fieldset className="form-section">
          <legend className="gh-label">{c.sectionMedia}</legend>
          {status === "published" && items.length === 0 && thumbUrl && (
            <img className="post-thumb" src={thumbUrl} alt={c.thumbAlt} />
          )}
          {status === "published" && <p className="gh-help">{c.mediaCleared}</p>}
          {items.length > 0 && (
            <ul className="media-grid">
              {items.map((it, i) => (
                <li key={it.key} className="media-item">
                  <button type="button" className="media-thumb" onClick={() => setViewing(i)} disabled={!it.url} aria-label={c.viewMedia(i + 1)}>
                    {it.url ? (
                      isVideo(it.mime) ? <video src={it.url} muted preload="metadata" /> : <img src={it.url} alt="" />
                    ) : null}
                    {i === 0 && <span className="media-cover">1</span>}
                    {it.url && isVideo(it.mime) && <span className="media-play" aria-hidden="true">▶</span>}
                  </button>
                  <div className="media-actions">
                    <button type="button" className="media-move" onClick={() => move(i, -1)} disabled={i === 0} aria-label={c.moveEarlier}>←</button>
                    <button type="button" className="media-move" onClick={() => move(i, 1)} disabled={i === items.length - 1} aria-label={c.moveLater}>→</button>
                    <button type="button" className="gh-link danger-link" onClick={() => remove(i)}>{c.removeMedia}</button>
                  </div>
                </li>
              ))}
            </ul>
          )}
          {viewing !== null && (
            <MediaViewer items={items} index={Math.min(viewing, items.length - 1)} onIndex={setViewing} onClose={() => setViewing(null)} />
          )}
          <div className="gh-field">
            <label className="gh-field-label" htmlFor="post-media">{c.addMedia}</label>
            <input
              id="post-media"
              className="gh-input gh-file"
              type="file"
              multiple
              accept={MEDIA_TYPES.join(",")}
              onChange={(e) => {
                addFiles(e.target.files);
                e.target.value = "";
              }}
              aria-describedby="post-media-help"
            />
            <p className="gh-help" id="post-media-help">{c.mediaHelp}</p>
            {fileErrors.map((m) => (
              <p key={m} className="gh-error">{m}</p>
            ))}
          </div>
        </fieldset>

        <fieldset className="form-section">
          <legend className="gh-label">{c.sectionWhen}</legend>
          {status === "published" ? (
            <div className={`gh-field${urlError ? " is-error" : ""}`}>
              <label className="gh-field-label" htmlFor="post-url">{c.publishedUrl}</label>
              <input id="post-url" className="gh-input" type="url" inputMode="url" value={values.published_url} onChange={(e) => set("published_url", e.target.value)} aria-invalid={!!urlError} />
              {urlError ? <p className="gh-error">{urlError}</p> : <p className="gh-help">{c.publishedUrlHelp}</p>}
            </div>
          ) : (
            <div className={`gh-field post-when${whenError ? " is-error" : ""}`}>
              <label className="gh-field-label" htmlFor="post-when">{c.when}</label>
              <input
                id="post-when"
                className="gh-input"
                type="datetime-local"
                value={values.when}
                onChange={(e) => set("when", e.target.value)}
                aria-invalid={!!whenError}
                aria-describedby={whenError ? "post-when-error" : "post-when-help"}
              />
              {whenError ? <p className="gh-error" id="post-when-error">{whenError}</p> : <p className="gh-help" id="post-when-help">{c.whenHelp}</p>}
            </div>
          )}
          <div className="gh-field">
            <label className="gh-field-label" htmlFor="post-notes">{c.notes}</label>
            <textarea id="post-notes" className="gh-input gh-textarea" rows={3} value={values.notes} onChange={(e) => set("notes", e.target.value)} aria-describedby="post-notes-help" />
            <p className="gh-help" id="post-notes-help">{c.notesHelp}</p>
          </div>
        </fieldset>

        {warnings.length > 0 && (
          <div className="gh-notice is-warning" role="status">
            <AlertCircleIcon />
            {warnings.length === 1 ? (
              <p>{warningText(warnings[0], c)}</p>
            ) : (
              <ul className="notice-list">
                {warnings.map((w) => (
                  <li key={w.kind + ("channel" in w ? w.channel : "")}>{warningText(w, c)}</li>
                ))}
              </ul>
            )}
          </div>
        )}

        {panel === "sendBack" && (
          <div className="gh-field confirm-box is-neutral">
            <label className="gh-field-label" htmlFor="post-review-note">{c.sendBackNote}</label>
            <textarea id="post-review-note" className="gh-input gh-textarea" rows={3} maxLength={2000} autoFocus value={note} onChange={(e) => setNote(e.target.value)} />
            <div className="form-actions">
              <button className="gh-btn gh-btn-primary gh-btn-sm" type="button" disabled={busy || !note.trim()} onClick={() => save("draft", { review_note: note.trim() })}>
                {c.sendBackConfirm}
              </button>
              <button className="gh-link" type="button" onClick={() => setPanel("none")}>{t.common.cancel}</button>
            </div>
          </div>
        )}

        {panel === "publish" && (
          <div className={`gh-field confirm-box is-neutral${urlError ? " is-error" : ""}`}>
            <label className="gh-field-label" htmlFor="post-publish-url">{c.publishedUrl}</label>
            <input
              id="post-publish-url"
              className="gh-input"
              type="url"
              inputMode="url"
              autoFocus
              placeholder="https://"
              value={values.published_url}
              onChange={(e) => set("published_url", e.target.value)}
              aria-invalid={!!urlError}
            />
            {urlError ? <p className="gh-error">{urlError}</p> : <p className="gh-help">{c.publishedUrlHelp}</p>}
            <div className="form-actions">
              <button className="gh-btn gh-btn-primary gh-btn-sm" type="button" disabled={busy || !!urlError} onClick={() => save("published")}>
                {c.confirmPublished}
              </button>
              <button className="gh-link" type="button" onClick={() => setPanel("none")}>{t.common.cancel}</button>
            </div>
          </div>
        )}

        {error && (
          <div className="gh-notice is-error" role="alert">
            <AlertCircleIcon />
            <p>{error}</p>
          </div>
        )}
        {message && !error && (
          <div className="gh-notice is-success" role="status">
            <CheckCircleIcon />
            <p>{message}</p>
          </div>
        )}

        {panel === "none" && (
          <>
            <div className="form-actions">
              {status === "draft" && (
                <>
                  <button className="gh-btn gh-btn-primary" type="button" disabled={busy} onClick={() => save("scheduled")}>
                    {busy ? t.common.saving : scheduleLabel}
                  </button>
                  <button className="gh-btn gh-btn-secondary" type="submit" disabled={busy}>{c.saveDraft}</button>
                </>
              )}
              {status === "pending" && isSuper && (
                <>
                  <button className="gh-btn gh-btn-primary" type="button" disabled={busy} onClick={() => save("scheduled")}>
                    {busy ? t.common.saving : c.approve}
                  </button>
                  <button className="gh-btn gh-btn-secondary" type="button" disabled={busy} onClick={() => setPanel("sendBack")}>{c.sendBack}</button>
                  <button className="gh-btn gh-btn-secondary" type="submit" disabled={busy}>{c.saveChanges}</button>
                </>
              )}
              {status === "pending" && !isSuper && (
                <>
                  <button className="gh-btn gh-btn-primary" type="submit" disabled={busy}>{busy ? t.common.saving : c.saveChanges}</button>
                  <button className="gh-link" type="button" disabled={busy} onClick={() => save("draft")}>{c.toDraft}</button>
                </>
              )}
              {status === "scheduled" && (
                <>
                  <button className="gh-btn gh-btn-primary" type="submit" disabled={busy || publishing}>{busy ? t.common.saving : c.saveChanges}</button>
                  {canPublishNow && (
                    <button className="gh-btn gh-btn-secondary" type="button" disabled={busy || publishing} onClick={publishNow}>
                      {publishing ? c.publishingNow : c.publishNow}
                    </button>
                  )}
                  {(!autoOn || hasManual || !hasAuto) && (
                    <button className="gh-btn gh-btn-secondary" type="button" disabled={busy || publishing} onClick={() => setPanel("publish")}>{c.markPublished}</button>
                  )}
                  <button className="gh-link" type="button" disabled={busy || publishing} onClick={() => save("draft")}>{c.toDraft}</button>
                </>
              )}
              {status === "published" && (
                <button className="gh-btn gh-btn-primary" type="submit" disabled={busy}>{busy ? t.common.saving : c.saveChanges}</button>
              )}
              {!editing && <Link className="gh-link" to="/contenido">{t.common.cancel}</Link>}
            </div>
            {((status === "draft" && needsApproval) || status === "scheduled") && (
              <p className="gh-small gh-muted form-hint">
                {status === "draft" ? c.approvalOn : autoOn && hasAuto ? (hasManual ? c.autoHint : c.autoHintOnlyAuto) : c.publishHint}
              </p>
            )}
          </>
        )}
      </form>

      {editing && (
        <DeleteZone
          label={c.deleteLabel}
          message={c.deleteMessage}
          confirmLabel={c.deleteConfirm}
          busyLabel={c.deleting}
          cancelLabel={t.common.cancel}
          error={deleteError}
          busy={deleting}
          onConfirm={onDelete}
        />
      )}
    </>
  );
}
