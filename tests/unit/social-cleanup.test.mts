// Deleting the media of published posts (at once with a thumbnail, after a week without) (supabase/functions/social-publish/cleanup.ts).
import { noThumbCutoff, NO_THUMB_KEEP_DAYS, sweepPublishedMedia, type MediaStore } from "../../supabase/functions/social-publish/cleanup.ts";

let pass = 0, fail = 0;
const ok = (name: string, cond: unknown) => { if (cond) pass++; else { fail++; console.log("FAIL", name); } };

type Post = { status: string; published_at: string | null; thumb?: boolean };
function fakeStore(posts: Record<string, Post>, media: { id: string; post: string; path: string }[], fails: { files?: boolean; rows?: boolean } = {}) {
  const files = new Set(media.map((m) => m.path));
  const rows = [...media];
  const log: string[] = [];
  const store: MediaStore = {
    async publishedMedia(before, limit) {
      return rows
        .filter((m) => {
          const p = posts[m.post];
          return p.status === "published" && p.published_at !== null && (p.thumb || p.published_at < before);
        })
        .slice(0, limit)
        .map(({ id, path }) => ({ id, path }));
    },
    async removeFiles(paths) {
      log.push("files");
      if (fails.files) return "storage down";
      paths.forEach((p) => files.delete(p));
      return null;
    },
    async deleteRows(ids) {
      log.push("rows");
      if (fails.rows) return "db down";
      for (const id of ids) rows.splice(rows.findIndex((r) => r.id === id), 1);
      return null;
    },
  };
  return { store, files, rows, log };
}

const NOW = new Date("2027-01-20T12:00:00Z");
ok("keep 7 days without thumbnail", NO_THUMB_KEEP_DAYS === 7);
ok("cutoff", noThumbCutoff(NOW) === "2027-01-13T12:00:00.000Z");

const posts: Record<string, Post> = {
  old: { status: "published", published_at: "2027-01-10T23:30:00Z" },
  recent: { status: "published", published_at: "2027-01-18T23:30:00Z" },
  justOut: { status: "published", published_at: "2027-01-20T11:55:00Z", thumb: true },
  thumbScheduled: { status: "scheduled", published_at: null, thumb: true },
  edge: { status: "published", published_at: "2027-01-13T12:00:00Z" },
  scheduled: { status: "scheduled", published_at: null },
};
const media = [
  { id: "1", post: "old", path: "old/a.png" },
  { id: "2", post: "old", path: "old/b.png" },
  { id: "3", post: "recent", path: "recent/v.mp4" },
  { id: "4", post: "edge", path: "edge/v.mp4" },
  { id: "5", post: "scheduled", path: "scheduled/v.mp4" },
  { id: "6", post: "justOut", path: "justOut/v.mp4" },
  { id: "7", post: "thumbScheduled", path: "thumbScheduled/v.mp4" },
];

{
  const f = fakeStore(posts, media);
  const r = await sweepPublishedMedia(f.store, NOW);
  ok("removes old and thumbnailed", r.removed === 3 && !r.error);
  ok("published with thumbnail goes at once", !f.files.has("justOut/v.mp4"));
  ok("scheduled with thumbnail kept", f.files.has("thumbScheduled/v.mp4"));
  ok("old files gone", !f.files.has("old/a.png") && !f.files.has("old/b.png"));
  ok("recent without thumbnail kept", f.files.has("recent/v.mp4"));
  ok("exactly 7 days kept", f.files.has("edge/v.mp4"));
  ok("scheduled kept", f.files.has("scheduled/v.mp4"));
  ok("rows gone", f.rows.length === 4 && !f.rows.some((m) => m.post === "old" || m.post === "justOut"));
  ok("files before rows", f.log.join(",") === "files,rows");
  const again = await sweepPublishedMedia(f.store, NOW);
  ok("second run does nothing", again.removed === 0 && f.log.length === 2);
}

{
  const f = fakeStore(posts, media, { files: true });
  const r = await sweepPublishedMedia(f.store, NOW);
  ok("storage error reported", r.removed === 0 && r.error === "files: storage down");
  ok("rows kept when files fail", f.rows.length === 7 && f.log.join(",") === "files");
}

{
  const f = fakeStore(posts, media, { rows: true });
  const r = await sweepPublishedMedia(f.store, NOW);
  ok("row error reported", r.error === "rows: db down");
  ok("rows kept for the retry", f.rows.length === 7);
}

{
  const many = Array.from({ length: 5 }, (_, i) => ({ id: `m${i}`, post: "old", path: `old/${i}.png` }));
  const f = fakeStore(posts, many);
  const r = await sweepPublishedMedia(f.store, NOW, 7, 3);
  ok("batch limit", r.removed === 3 && f.rows.length === 2);
}

console.log(`${pass}/${pass + fail} passed`);
process.exit(fail ? 1 : 0);
