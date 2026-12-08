-- Grand Hill Back Office — 0023 "reviewer" role (Meta App Review and similar outside reviewers)
--
-- HOW TO RUN: Supabase dashboard > SQL Editor > paste this whole file > Run. Once, after 0022.
-- Then deploy admin-users (accepts the new role) and social-publish (lets a reviewer reply).
--
-- A reviewer only works with leads: sees them with their history and Messenger / Instagram
-- conversation, changes their stage or follow-up date, records notes and replies to messages.
-- Bids, clients, projects, subcontractors, content, settings and the rest stay closed by RLS, not
-- just hidden from the menu. A reviewer can't create, convert or delete leads.

begin;

alter type public.app_role add value if not exists 'reviewer';

-- Compared as text: a new enum value can't be used in the transaction that adds it.
create function public.is_reviewer()
returns boolean
language sql stable security definer
set search_path = ''
as $$ select coalesce(public.current_app_role()::text = 'reviewer', false) $$;

revoke all on function public.is_reviewer() from public, anon;
grant execute on function public.is_reviewer() to authenticated;

create policy leads_reviewer_read on public.leads for select to authenticated
  using (public.is_reviewer());
create policy leads_reviewer_update on public.leads for update to authenticated
  using (public.is_reviewer()) with check (public.is_reviewer());

create policy lead_activities_reviewer_read on public.lead_activities for select to authenticated
  using (public.is_reviewer());
create policy lead_activities_reviewer_insert on public.lead_activities for insert to authenticated
  with check (public.is_reviewer() and created_by = auth.uid());

create policy meta_conversations_reviewer_read on public.meta_conversations for select to authenticated
  using (public.is_reviewer());

-- The team's names, to show who owns each lead and who wrote each note.
create policy profiles_reviewer_read_staff on public.profiles for select to authenticated
  using (public.is_reviewer() and role in ('super_admin', 'admin'));

commit;
