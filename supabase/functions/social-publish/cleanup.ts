// Frees storage: once a post is published, its images and videos are deleted from the
// social-media bucket (and their rows from social_post_media). Facebook and Instagram keep their
// own copy; the post stays on the calendar with its thumbnail (0025) and its links.
//
// A post with no thumbnail yet (saved before 0025, or the browser couldn't make one) keeps its
// media for NO_THUMB_KEEP_DAYS, so there is time to open it and let the app make one.
//
// Runs on every pg_cron call of social-publish, a small batch at a time. Files go first and rows
// second, so a failure halfway is retried on the next run instead of leaving files nobody points to.

export const NO_THUMB_KEEP_DAYS = 7;
export const CLEANUP_BATCH = 50;

/** Published posts without a thumbnail lose their media once published before this moment. */
export function noThumbCutoff(now: Date, days = NO_THUMB_KEEP_DAYS): string {
  return new Date(now.getTime() - days * 24 * 60 * 60 * 1000).toISOString();
}

export type MediaStore = {
  /** Media rows of posts with status "published" that have a thumbnail, or were published before `noThumbBefore`. */
  publishedMedia(noThumbBefore: string, limit: number): Promise<{ id: string; path: string }[]>;
  /** Deletes the files from the bucket; returns an error message, or null. */
  removeFiles(paths: string[]): Promise<string | null>;
  /** Deletes the media rows; returns an error message, or null. */
  deleteRows(ids: string[]): Promise<string | null>;
};

export async function sweepPublishedMedia(
  store: MediaStore,
  now: Date,
  days = NO_THUMB_KEEP_DAYS,
  limit = CLEANUP_BATCH,
): Promise<{ removed: number; error?: string }> {
  const rows = await store.publishedMedia(noThumbCutoff(now, days), limit);
  if (!rows.length) return { removed: 0 };
  const filesError = await store.removeFiles(rows.map((r) => r.path));
  if (filesError) return { removed: 0, error: `files: ${filesError}` };
  const rowsError = await store.deleteRows(rows.map((r) => r.id));
  if (rowsError) return { removed: 0, error: `rows: ${rowsError}` };
  return { removed: rows.length };
}
