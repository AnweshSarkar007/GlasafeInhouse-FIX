-- One round-trip unread-count reader for the chat sidebar/badge.
-- Applied manually in Supabase SQL editor (see CLAUDE.md).
create or replace function get_chat_unread_counts(p_user_id uuid)
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  with unread as (
    select
      m.conversation_id,
      count(*)::int as unread_count
    from chat_conversation_members cm
    join chat_messages m
      on m.conversation_id = cm.conversation_id
     and m.sender_id <> p_user_id
     and (cm.last_read_at is null or m.created_at > cm.last_read_at)
    where cm.user_id = p_user_id
    group by m.conversation_id
  )
  select jsonb_build_object(
    'totalUnread', coalesce(sum(unread_count), 0)::int,
    'byConversation', coalesce(
      jsonb_object_agg(conversation_id::text, unread_count),
      '{}'::jsonb
    )
  )
  from unread;
$$;

revoke all on function public.get_chat_unread_counts(uuid) from public, anon, authenticated;
grant execute on function public.get_chat_unread_counts(uuid) to service_role;
