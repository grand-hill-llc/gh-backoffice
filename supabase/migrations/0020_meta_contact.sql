-- Grand Hill Back Office — 0020 telling apart the people who write on Facebook and Instagram
--
-- HOW TO RUN: Supabase dashboard > SQL Editor > paste this whole file > Run. Once, after 0019.
-- Then deploy meta-webhook again (it sends the email and phone found in the message).
-- The old meta-webhook keeps working with this migration until it is redeployed.
--
-- Meta only shares the person's name (and, on Instagram, their @username) once the app has
-- Advanced Access, and never their email or phone. Until now a lead without a name was called just
-- "Facebook" or "Instagram", so two people looked the same. Now:
--   * without a name, the lead is "Messenger · 4821" or "Instagram · 0937" (end of the id Meta
--     gives each person), different for each conversation;
--   * when the name arrives later, it replaces that placeholder (never a name the team wrote);
--   * an email or phone the person writes in a message fills the lead's email or phone if empty.

begin;

-- Placeholder name for a person Meta hasn't named yet.
create function public.meta_placeholder_name(p_channel text, p_sender_id text)
returns text
language sql
immutable
set search_path = ''
as $$
  select case p_channel when 'instagram' then 'Instagram' else 'Messenger' end || ' · ' || right(p_sender_id, 4)
$$;

drop function public.ingest_meta_message(text, text, text, text, timestamptz, text, text, text);

-- Same as in 0018, plus the email and phone found in the message. The new parameters have
-- defaults, so the meta-webhook deployed before this migration still calls it.
create function public.ingest_meta_message(
  p_channel   text,
  p_sender_id text,
  p_mid       text,
  p_summary   text,
  p_sent_at   timestamptz,
  p_name      text,
  p_username  text,
  p_lead_name text,
  p_email     text default null,
  p_phone     text default null
)
returns table (lead_id uuid, created boolean)
language plpgsql
security definer
set search_path = ''
as $$
#variable_conflict use_column
declare
  v_conv        public.meta_conversations;
  v_lead        uuid;
  v_new         boolean := false;
  v_owner       uuid;
  v_today       date := (now() at time zone 'America/New_York')::date;
  v_placeholder text := public.meta_placeholder_name(p_channel, p_sender_id);
  v_name        text := nullif(trim(p_lead_name), '');
begin
  if p_channel not in ('facebook', 'instagram') then
    raise exception 'unknown channel %', p_channel;
  end if;

  insert into public.meta_conversations as c (channel, sender_id, name, username)
  values (p_channel, p_sender_id, nullif(trim(p_name), ''), nullif(trim(p_username), ''))
  on conflict (channel, sender_id) do update
    set name = coalesce(nullif(trim(excluded.name), ''), c.name),
        username = coalesce(nullif(trim(excluded.username), ''), c.username)
  returning * into v_conv;

  insert into public.meta_messages (mid, conversation_id) values (p_mid, v_conv.id)
  on conflict (mid) do nothing;
  if not found then
    return; -- already recorded
  end if;

  -- Its lead, if still open.
  select l.id into v_lead
    from public.leads l
   where l.id = v_conv.lead_id and l.status in ('new', 'contacted', 'qualified');

  if v_lead is null then
    select s.website_lead_owner into v_owner from public.app_settings s;
    if v_owner is not null and not exists (
      select 1 from public.profiles p where p.id = v_owner and p.role in ('super_admin', 'admin')
    ) then
      v_owner := null;
    end if;
    insert into public.leads (name, source, status, owner_id, next_follow_up, created_by)
    values (coalesce(v_name, v_placeholder), p_channel::public.lead_source, 'new', v_owner, v_today, null)
    returning id into v_lead;
    v_new := true;
  else
    update public.leads set next_follow_up = v_today
     where id = v_lead and (next_follow_up is null or next_follow_up > v_today);
    -- The real name replaces a placeholder (also the 0018 one), never a name the team wrote.
    if v_name is not null then
      update public.leads set name = v_name
       where id = v_lead
         and name in (v_placeholder, case p_channel when 'instagram' then 'Instagram' else 'Facebook' end);
    end if;
  end if;

  -- What the person wrote fills the contact details still empty.
  update public.leads
     set email = coalesce(nullif(trim(email), ''), left(nullif(trim(p_email), ''), 200)),
         phone = coalesce(nullif(trim(phone), ''), left(nullif(trim(p_phone), ''), 50))
   where id = v_lead
     and ((nullif(trim(email), '') is null and nullif(trim(p_email), '') is not null)
       or (nullif(trim(phone), '') is null and nullif(trim(p_phone), '') is not null));

  insert into public.lead_activities (lead_id, kind, occurred_at, summary, created_by)
  values (v_lead, 'message', coalesce(p_sent_at, now()), left(coalesce(nullif(trim(p_summary), ''), '—'), 4000), null);

  update public.meta_conversations
     set lead_id = v_lead, message_count = message_count + 1,
         last_message_at = greatest(coalesce(last_message_at, p_sent_at), coalesce(p_sent_at, now()))
   where id = v_conv.id;

  return query select v_lead, v_new;
end;
$$;

revoke all on function public.ingest_meta_message(text, text, text, text, timestamptz, text, text, text, text, text) from public, anon, authenticated;
grant execute on function public.ingest_meta_message(text, text, text, text, timestamptz, text, text, text, text, text) to service_role;

-- Leads already called "Facebook" or "Instagram": the name we know, else the placeholder.
update public.leads l
   set name = coalesce(
         nullif(trim(c.name), ''),
         case when nullif(trim(c.username), '') is not null then '@' || trim(c.username) end,
         public.meta_placeholder_name(c.channel, c.sender_id))
  from public.meta_conversations c
 where c.lead_id = l.id
   and l.name = case c.channel when 'instagram' then 'Instagram' else 'Facebook' end;

commit;
