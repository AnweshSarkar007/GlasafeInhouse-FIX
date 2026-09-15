-- Group-messaging migration, part 1 of 3 (see create_chat_conversation_members.sql
-- and the chat_messages ALTER at the bottom of create_chat_messages.sql).
--
-- One row per conversation, 1:1 or group. dm_key exists only to make a 1:1
-- thread get-or-create race-safe: it is least(user_a,user_b)::text || ':' ||
-- greatest(user_a,user_b)::text for a direct conversation, and null for a
-- group, so the partial unique index below lets chatConversations.js do a
-- plain upsert-on-conflict instead of a check-then-insert.
--
-- last_message_* is denormalized on purpose. The old getConversations() (see
-- chatCore.js) scanned the newest 500 chat_messages rows and folded them by
-- peer in Node - a single busy conversation can fill all 500 rows and evict
-- every other conversation from a user's list. Keeping the latest message on
-- the conversation row itself means the list query is "join membership to
-- conversations, order by last_message_at, limit N" - bounded by conversation
-- count, not message count. It is written by chatConversations.sendMessage()
-- alongside the chat_messages insert, not by a trigger.
create table chat_conversations (
  id uuid primary key default gen_random_uuid(),
  is_group boolean not null default false,
  title text,                                              -- null for 1:1, required for groups
  avatar_url text,
  dm_key text,                                              -- see above; null for groups
  created_by uuid references employee_users(id),
  created_at timestamptz not null default now(),
  last_message_at timestamptz,
  last_message_body text,
  last_message_sender_id uuid references employee_users(id)
);

create unique index chat_conversations_dm_key_uidx
  on chat_conversations (dm_key) where dm_key is not null;

-- Conversation list, newest activity first.
create index chat_conversations_last_message_idx
  on chat_conversations (last_message_at desc);
