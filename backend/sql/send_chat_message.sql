-- Atomic text-message insert plus conversation-preview update.
-- Applied manually in Supabase SQL editor (see CLAUDE.md).
create or replace function send_chat_message(
  p_sender_id uuid,
  p_conversation_id uuid,
  p_body text
)
returns chat_messages
language plpgsql
security definer
set search_path = public
as $$
declare
  v_message chat_messages%rowtype;
begin
  if p_body is null or btrim(p_body) = '' then
    raise exception 'Message body is required';
  end if;

  if not exists (
    select 1 from chat_conversation_members
    where conversation_id = p_conversation_id and user_id = p_sender_id
  ) then
    raise exception 'Not a member of this conversation';
  end if;

  insert into chat_messages (sender_id, recipient_id, conversation_id, kind, body)
  values (p_sender_id, null, p_conversation_id, 'message', btrim(p_body))
  returning * into v_message;

  update chat_conversations
  set last_message_at = v_message.created_at,
      last_message_body = v_message.body,
      last_message_sender_id = p_sender_id
  where id = p_conversation_id;

  return v_message;
end;
$$;

revoke all on function public.send_chat_message(uuid, uuid, text) from public, anon, authenticated;
grant execute on function public.send_chat_message(uuid, uuid, text) to service_role;
