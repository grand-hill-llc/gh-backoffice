-- Grand Hill Back Office — 0021 business card signups (subscribers + leads)
--
-- HOW TO RUN: Supabase dashboard > SQL Editor > paste this whole file > Run. Once, after 0020 (or 0019).
-- Apply it BEFORE deploying the website-lead version that handles the "card-subscribe" form,
-- and before the app version with the Suscriptores page.
--
-- Each business card QR (grandhillcorp.com/card/<slug>) has a "Stay in touch" form. A signup:
--   * becomes a lead with source "business_card", owned by the person on that card (or the default
--     website owner from Configuración when the card has none), follow-up in 7 days, and the signup
--     in its history. If an open lead with that email exists, the signup is added to it instead.
--   * is kept in public.subscribers with when they consented and, later, when they unsubscribed.
--     That list (active rows only) is the one to use for emails.
-- ACCESS: staff read both lists; staff can mark an unsubscribe; super admins choose each card's owner.

-- A new enum value must be committed before it is used, so it goes outside the transaction.
alter type public.lead_source add value if not exists 'business_card';

begin;

-- ---------------------------------------------------------------- cards
create table public.business_cards (
  slug        text primary key check (slug ~ '^[a-z0-9-]{1,40}$'),   -- as in /card/<slug>
  person_name text,
  owner_id    uuid references public.profiles (id) on delete set null,  -- who gets its leads
  created_at  timestamptz not null default now()
);

-- Today's cards. Owners are matched by their login email; anything not found stays empty
-- (its leads then go to the default website owner) and can be set on the Suscriptores page.
insert into public.business_cards (slug, person_name, owner_id) values
  ('adrian', 'Adrian Gerig', (
     select id from public.profiles
      where lower(email) in ('agerig@grandhillcorp.com', 'adriangerig@gmail.com') and role in ('super_admin', 'admin')
      order by lower(email) = 'agerig@grandhillcorp.com' desc limit 1)),
  ('julio', 'Julio Canelo', (
     select id from public.profiles
      where lower(email) = 'jcanelo@grandhillcorp.com' and role in ('super_admin', 'admin')
      limit 1));

-- ---------------------------------------------------------------- subscribers
create table public.subscribers (
  id              uuid primary key default gen_random_uuid(),
  email           text not null check (email = lower(trim(email)) and email ~ '^[^\s@]+@[^\s@]+\.[^\s@]+$'),
  name            text not null check (length(trim(name)) > 0),
  company         text,
  card            text references public.business_cards (slug) on delete set null,  -- card they signed up from
  page            text,                                                              -- page path, e.g. /card/julio
  lead_id         uuid references public.leads (id) on delete set null,
  consented_at    timestamptz not null default now(),   -- last time they ticked the consent box
  unsubscribed_at timestamptz,                          -- set when they ask to stop; null = active
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  unique (email)
);

create index on public.subscribers (card);
create trigger set_updated_at before update on public.subscribers for each row execute function public.set_updated_at();

-- ---------------------------------------------------------------- row level security
alter table public.business_cards enable row level security;
alter table public.subscribers    enable row level security;
revoke all on public.business_cards, public.subscribers from anon, authenticated;

grant select on public.business_cards to authenticated;
grant update (owner_id) on public.business_cards to authenticated;
create policy business_cards_staff_read on public.business_cards for select to authenticated
  using (public.is_staff());
create policy business_cards_super_admin_update on public.business_cards for update to authenticated
  using (public.is_super_admin()) with check (public.is_super_admin());

grant select on public.subscribers to authenticated;
grant update (unsubscribed_at) on public.subscribers to authenticated;
create policy subscribers_staff_read on public.subscribers for select to authenticated
  using (public.is_staff());
create policy subscribers_staff_update on public.subscribers for update to authenticated
  using (public.is_staff()) with check (public.is_staff());

-- ---------------------------------------------------------------- signup
-- Records one signup. Called by the website-lead Edge Function only (service role), after it has
-- checked Netlify's signature and that the consent box was ticked.
create function public.ingest_card_signup(
  p_card    text,
  p_name    text,
  p_email   text,
  p_company text,
  p_page    text
)
returns table (subscriber_id uuid, lead_id uuid, created boolean)
language plpgsql
security definer
set search_path = ''
as $$
#variable_conflict use_column
declare
  v_email   text := lower(trim(p_email));
  v_name    text := left(trim(p_name), 200);
  v_company text := nullif(left(trim(coalesce(p_company, '')), 200), '');
  v_card    public.business_cards;
  v_owner   uuid;
  v_lead    uuid;
  v_new     boolean := false;
  v_sub     uuid;
  v_lang    text;
  v_person  text;
  v_summary text;
  v_follow  date := (now() at time zone 'America/New_York')::date + 7;
begin
  if p_card is null or p_card !~ '^[a-z0-9-]{1,40}$' then
    raise exception 'invalid card %', p_card;
  end if;
  if v_email is null or v_email !~ '^[^\s@]+@[^\s@]+\.[^\s@]+$' then
    raise exception 'invalid email';
  end if;
  if coalesce(v_name, '') = '' then
    raise exception 'missing name';
  end if;

  -- A card added to the website later shows up here without an owner until someone picks one.
  insert into public.business_cards (slug) values (p_card) on conflict (slug) do nothing;
  select * into v_card from public.business_cards c where c.slug = p_card;

  -- Owner: the card's person if they are still staff, else the default website owner.
  v_owner := v_card.owner_id;
  if v_owner is not null and not exists (
    select 1 from public.profiles p where p.id = v_owner and p.role in ('super_admin', 'admin')
  ) then
    v_owner := null;
  end if;
  select to_jsonb(s) ->> 'staff_lang' into v_lang from public.app_settings s;
  if v_owner is null then
    select s.website_lead_owner into v_owner from public.app_settings s;
    if v_owner is not null and not exists (
      select 1 from public.profiles p where p.id = v_owner and p.role in ('super_admin', 'admin')
    ) then
      v_owner := null;
    end if;
  end if;

  v_person := coalesce(v_card.person_name, initcap(p_card));
  v_summary := case when v_lang = 'en'
    then format('Signed up for updates from %s''s business card', v_person)
    else format('Se suscribió a las novedades desde la tarjeta de %s', v_person)
  end || coalesce(case when v_lang = 'en' then ' (company: ' else ' (empresa: ' end || v_company || ')', '') || '.';

  -- Lead: the open one with this email, or a new one.
  select l.id into v_lead
    from public.leads l
   where lower(l.email) = v_email and l.status in ('new', 'contacted', 'qualified')
   order by l.created_at desc
   limit 1;

  if v_lead is null then
    insert into public.leads (name, company, email, source, status, owner_id, next_follow_up, created_by)
    values (v_name, v_company, v_email, 'business_card', 'new', v_owner, v_follow, null)
    returning id into v_lead;
    v_new := true;
  else
    update public.leads
       set owner_id = coalesce(owner_id, v_owner),
           company = coalesce(company, v_company)
     where id = v_lead;
  end if;

  insert into public.lead_activities (lead_id, kind, summary, created_by)
  values (v_lead, 'note', v_summary, null);

  -- Subscriber: signing up again renews the consent and undoes an earlier unsubscribe.
  insert into public.subscribers as s (email, name, company, card, page, lead_id)
  values (v_email, v_name, v_company, p_card, nullif(left(trim(coalesce(p_page, '')), 200), ''), v_lead)
  on conflict (email) do update
    set name = excluded.name,
        company = coalesce(excluded.company, s.company),
        card = excluded.card,
        page = coalesce(excluded.page, s.page),
        lead_id = excluded.lead_id,
        consented_at = now(),
        unsubscribed_at = null
  returning id into v_sub;

  return query select v_sub, v_lead, v_new;
end;
$$;

revoke all on function public.ingest_card_signup(text, text, text, text, text) from public, anon, authenticated;
grant execute on function public.ingest_card_signup(text, text, text, text, text) to service_role;

commit;
