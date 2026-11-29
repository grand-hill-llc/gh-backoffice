-- Grand Hill Back Office — 0018 leads from Facebook and Instagram messages
--
-- HOW TO RUN: Supabase dashboard > SQL Editor > paste this whole file > Run. Once, after 0017.
-- Safe before Meta sends anything: it only adds tables and a function the meta-webhook Edge
-- Function uses (see README, "Mensajes de Facebook e Instagram").
--
-- Someone writing to the Grand Hill Page (Messenger) or to @grandhillcorp (Instagram Direct) becomes
-- a lead, like a website request: source facebook or instagram, follow-up today, the message in its
-- history and the default owner from Configuración. Later messages from the same person go to that
-- lead while it is open; once it is converted or lost, a new message opens a new lead.
-- Replies are still written in Meta Business Suite; the app only records what comes in.

begin;

-- One row per person per network. sender_id is Meta's id for that person on that Page or account.
create table public.meta_conversations (
  id              uuid primary key default gen_random_uuid(),
  channel         text not null check (channel in ('facebook', 'instagram')),
  sender_id       text not null check (length(sender_id) between 1 and 64),
  name            text,
  username        text,
  lead_id         uuid references public.leads (id) on delete set null,
  message_count   int not null default 0,
  last_message_at timestamptz,
  created_at      timestamptz not null default now(),
  unique (channel, sender_id)
);

create index on public.meta_conversations (lead_id);

-- Message ids already recorded: Meta can deliver the same webhook more than once.
create table public.meta_messages (
  mid             text primary key,
  conversation_id uuid not null references public.meta_conversations (id) on delete cascade,
  received_at     timestamptz not null default now()
);

alter table public.meta_conversations enable row level security;
alter table public.meta_messages enable row level security;
revoke all on public.meta_conversations, public.meta_messages from anon, authenticated;
grant select on public.meta_conversations to authenticated;
create policy meta_conversations_staff_read on public.meta_conversations for select to authenticated
  using (public.is_staff());

-- Records one incoming message. Called by the Edge Function only (service role).
-- Returns the lead it went to and whether that lead is new; nothing if the message was already in.
create function public.ingest_meta_message(
  p_channel   text,
  p_sender_id text,
  p_mid       text,
  p_summary   text,
  p_sent_at   timestamptz,
  p_name      text,
  p_username  text,
  p_lead_name text
)
returns table (lead_id uuid, created boolean)
language plpgsql
security definer
set search_path = ''
as $$
#variable_conflict use_column
declare
  v_conv  public.meta_conversations;
  v_lead  uuid;
  v_new   boolean := false;
  v_owner uuid;
  v_today date := (now() at time zone 'America/New_York')::date;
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
    values (
      coalesce(nullif(trim(p_lead_name), ''), case p_channel when 'instagram' then 'Instagram' else 'Facebook' end),
      p_channel::public.lead_source, 'new', v_owner, v_today, null
    )
    returning id into v_lead;
    v_new := true;
  else
    update public.leads set next_follow_up = v_today
     where id = v_lead and (next_follow_up is null or next_follow_up > v_today);
  end if;

  insert into public.lead_activities (lead_id, kind, occurred_at, summary, created_by)
  values (v_lead, 'message', coalesce(p_sent_at, now()), left(coalesce(nullif(trim(p_summary), ''), '—'), 4000), null);

  update public.meta_conversations
     set lead_id = v_lead, message_count = message_count + 1,
         last_message_at = greatest(coalesce(last_message_at, p_sent_at), coalesce(p_sent_at, now()))
   where id = v_conv.id;

  return query select v_lead, v_new;
end;
$$;

revoke all on function public.ingest_meta_message(text, text, text, text, timestamptz, text, text, text) from public, anon, authenticated;
grant execute on function public.ingest_meta_message(text, text, text, text, timestamptz, text, text, text) to service_role;

commit;
