-- Chat messages and task assignments.
-- Single table with kind='message' or 'task'; Tasks tab queries via partial index on open tasks.
--
-- Tasks stay 1:1-only (see complete_chat_task() in create_chat_completed_tasks.sql,
-- which is unchanged by the group-messaging migration): sender_id/recipient_id
-- keep meaning exactly what they mean today for kind='task' rows, including
-- personal tasks where sender_id = recipient_id.
--
-- For kind='message' rows, a conversation_id (added below) is now the source
-- of truth for who the message belongs to. sender_id is still populated on
-- every message (needed for "SenderName: snippet" list previews and the
-- sender-name-above-bubble rendering in group threads). recipient_id is only
-- meaningful for a legacy/never-backfilled 1:1 row with no conversation_id
-- yet; a group message has no single recipient, which is why recipient_id had
-- to be made nullable.
create table chat_messages (
  id uuid primary key default gen_random_uuid(),
  sender_id uuid not null references employee_users(id),
  recipient_id uuid not null references employee_users(id),
  kind text not null default 'message' check (kind in ('message', 'task')),
  body text not null,
  task_status text check (task_status in ('open', 'done') or task_status is null),
  read_at timestamptz,
  created_at timestamptz not null default now(),
  completed_at timestamptz
);

-- Thread lookup: least/greatest makes sender/recipient order-independent
create index chat_messages_thread_idx on chat_messages (least(sender_id, recipient_id), greatest(sender_id, recipient_id), created_at);

-- Tasks tab: open tasks assigned to me (kind='task' and task_status='open')
create index chat_messages_open_tasks_idx on chat_messages (recipient_id, created_at) where kind = 'task' and task_status = 'open';

-- Tasks assigned by me
create index chat_messages_sender_open_tasks_idx on chat_messages (sender_id, created_at) where kind = 'task' and task_status = 'open';

-- Unread count (legacy 1:1 path only - group unread is computed from
-- chat_conversation_members.last_read_at, see create_chat_conversation_members.sql)
create index chat_messages_unread_idx on chat_messages (recipient_id) where read_at is null;

-- Group-messaging migration, part 3 of 3 (see create_chat_conversations.sql and
-- create_chat_conversation_members.sql, which must be applied first - this ALTER
-- references chat_conversations).
--
-- HARD GATE: `recipient_id` must be made nullable in this same manual SQL step,
-- applied before any deployed code sends the first group message. A group
-- message has no single recipient, so the first insert without a recipient_id
-- would violate the original NOT NULL constraint and 500 the request. Every
-- other row (1:1 messages, all tasks) keeps populating recipient_id exactly as
-- before - this only relaxes the constraint, it does not stop anything from
-- being written.
alter table chat_messages add column conversation_id uuid references chat_conversations(id);
alter table chat_messages alter column recipient_id drop not null;

create index chat_messages_conversation_created_idx on chat_messages (conversation_id, created_at);

-- One-time backfill: give every existing 1:1 thread a chat_conversations row
-- (and 2-row membership) so old messages show up in the new conversation-based
-- list/thread queries. Idempotent via chat_conversations_dm_key_uidx, so it is
-- safe to re-run. Excludes personal tasks (sender_id = recipient_id), which
-- never had a "conversation" and still don't need one. Safe to run any time
-- after the columns above exist - it does not block deploying the backend
-- service/route changes that read conversation_id, since those simply see an
-- empty result for a not-yet-backfilled pair until this runs.
insert into chat_conversations (is_group, dm_key, created_at)
select
  false,
  least(sender_id, recipient_id)::text || ':' || greatest(sender_id, recipient_id)::text,
  min(created_at)
from chat_messages
where sender_id <> recipient_id
group by least(sender_id, recipient_id), greatest(sender_id, recipient_id)
on conflict (dm_key) where dm_key is not null do nothing;

insert into chat_conversation_members (conversation_id, user_id)
select c.id, u.user_id
from chat_conversations c
cross join lateral (
  values
    (split_part(c.dm_key, ':', 1)::uuid),
    (split_part(c.dm_key, ':', 2)::uuid)
) as u(user_id)
where c.dm_key is not null
on conflict (conversation_id, user_id) do nothing;

update chat_messages m
set conversation_id = c.id
from chat_conversations c
where c.dm_key = least(m.sender_id, m.recipient_id)::text || ':' || greatest(m.sender_id, m.recipient_id)::text
  and m.conversation_id is null
  and m.sender_id <> m.recipient_id;

-- Backfilled conversations otherwise carry no last_message_* - they were only
-- ever stamped with a created_at above. Without this, getConversationsForUser()
-- (which orders by last_message_at) sorts every pre-existing thread behind any
-- brand-new one, and the frontend renders a null lastMessageAt/lastMessage as
-- "1 Jan 70" with an empty preview until someone sends a new message in it.
update chat_conversations c
set last_message_at = latest.created_at,
    last_message_body = latest.body,
    last_message_sender_id = latest.sender_id
from (
  select distinct on (conversation_id) conversation_id, created_at, body, sender_id
  from chat_messages
  where conversation_id is not null
  order by conversation_id, created_at desc
) as latest
where latest.conversation_id = c.id;
