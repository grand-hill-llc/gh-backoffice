-- Grand Hill Back Office — 0024 Spanish texts for client proposals
--
-- HOW TO RUN: Supabase dashboard > SQL Editor > paste this whole file > Run. Once, after 0023.
-- Apply it BEFORE deploying the app version that uses it.
--
-- The team writes bids in English. A proposal in Spanish uses these Spanish versions of the
-- texts the client reads (bid title and scope, estimate line descriptions and units, standard
-- terms); where one is empty, the English text is shown. They are filled by hand or with the
-- "Translate" button (Edge Function translate) and always reviewed by a person before sending.

begin;

alter table public.bids
  add column title_es text check (title_es is null or length(title_es) <= 300),
  add column scope_es text check (scope_es is null or length(scope_es) <= 10000);

alter table public.estimate_lines
  add column description_es text check (description_es is null or length(description_es) <= 1000),
  add column unit_es        text check (unit_es is null or length(unit_es) <= 50);

alter table public.app_settings
  add column proposal_terms_es text check (proposal_terms_es is null or length(proposal_terms_es) <= 5000);

grant update (proposal_terms_es) on public.app_settings to authenticated;

commit;
