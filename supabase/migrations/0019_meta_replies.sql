-- Grand Hill Back Office — 0019 replying to Facebook and Instagram messages from the app
--
-- HOW TO RUN: Supabase dashboard > SQL Editor > paste this whole file > Run. Once, after 0018.
-- Apply it BEFORE deploying the social-publish version that sends replies.
--
-- A lead that came from Messenger or Instagram Direct (0018) gets a reply box. The social-publish
-- Edge Function sends the text through Meta and then calls record_meta_reply, which writes the
-- reply in the lead's history with who sent it, and marks a new lead as contacted.
-- Meta only lets a business reply within 24 hours of the person's last message
-- (meta_conversations.last_message_at); the function checks that before sending.

begin;

alter table public.meta_conversations add column last_reply_at timestamptz;

-- Records a reply already sent through Meta. Called by the Edge Function only (service role).
-- Returns the new history entry.
create function public.record_meta_reply(
  p_conversation uuid,
  p_mid          text,
  p_summary      text,
  p_user         uuid
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_lead     uuid;
  v_activity uuid;
begin
  select c.lead_id into v_lead from public.meta_conversations c where c.id = p_conversation;
  if v_lead is null then
    raise exception 'no_lead';
  end if;

  -- Meta echoes our own messages to the webhook; the webhook skips echoes, and the id is kept too.
  if p_mid is not null then
    insert into public.meta_messages (mid, conversation_id) values (p_mid, p_conversation)
    on conflict (mid) do nothing;
  end if;

  insert into public.lead_activities (lead_id, kind, occurred_at, summary, created_by)
  values (v_lead, 'message', now(), left(coalesce(nullif(trim(p_summary), ''), '—'), 4000), p_user)
  returning id into v_activity;

  -- Answering a new lead means it has been contacted, as when a message is logged by hand.
  update public.leads set status = 'contacted' where id = v_lead and status = 'new';

  update public.meta_conversations set last_reply_at = now() where id = p_conversation;

  return v_activity;
end;
$$;

revoke all on function public.record_meta_reply(uuid, text, text, uuid) from public, anon, authenticated;
grant execute on function public.record_meta_reply(uuid, text, text, uuid) to service_role;

commit;
