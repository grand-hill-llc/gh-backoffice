-- Grand Hill Back Office — 0025 Thumbnails for social posts
--
-- HOW TO RUN: Supabase dashboard > SQL Editor > paste this whole file > Run. Once, after 0024.
-- Apply it BEFORE deploying the app version that uses it.
--
-- Storage is limited, so once a post is published its images and videos are deleted from the
-- social-media bucket (Edge Function social-publish, cleanup.ts): Facebook and Instagram keep
-- their own copy. What stays is a small JPEG of the cover, made in the browser when the post is
-- saved, so the calendar still shows what went out. It lives in the same bucket, under the post.

begin;

alter table public.social_posts
  add column thumb_path text,
  add constraint social_posts_thumb_path check (thumb_path is null or thumb_path like id::text || '/%');

commit;
