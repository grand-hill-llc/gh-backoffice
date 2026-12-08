-- Grand Hill Back Office — 0022 leads update live (Supabase Realtime)
--
-- HOW TO RUN: Supabase dashboard > SQL Editor > paste this whole file > Run. Once, after 0021.
-- It can run again without harm.
--
-- The app listens to changes in leads, their history and the Messenger / Instagram conversations,
-- so a message that arrives shows up on the open lead, in the list and as a mark next to Leads in the
-- menu, without reloading. Realtime keeps the same Row Level Security: each person only receives the
-- rows they can already read.

begin;

do $$
begin
  if not exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    create publication supabase_realtime;
  end if;
end $$;

do $$
declare
  t text;
begin
  foreach t in array array['leads', 'lead_activities', 'meta_conversations'] loop
    if not exists (
      select 1 from pg_publication_tables
       where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = t
    ) then
      execute format('alter publication supabase_realtime add table public.%I', t);
    end if;
  end loop;
end $$;

commit;
