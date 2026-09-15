-- Group-messaging migration, part 2 of 3 (see create_chat_conversations.sql
-- and the chat_messages ALTER at the bottom of create_chat_messages.sql).
--
-- Membership + per-member state for a conversation. Two things this table
-- deliberately replaces rather than adds to:
--   - last_read_at is a per-member watermark, replacing chat_messages.read_at
--     (a single column, i.e. "one reader") for anything with a
--     conversation_id. Group read state is "have you seen up to this
--     timestamp", not per-message receipts.
--   - hidden_at replaces chat_hidden_conversations(user_id, peer_id) for any
--     row with a conversation_id, using the same trick that table used: it is
--     a timestamp, not a boolean, so getConversationsForUser() hides a
--     conversation only while last_message_at predates the dismissal - any
--     new traffic brings it back automatically. chat_hidden_conversations
--     itself is kept (not dropped) for the legacy 1:1 rows chatCore.js still
--     owns; see that table's own file for the "no longer written" note.
--
-- role gates conversations/:id/members - any member can add, only an admin
-- can remove (chatConversations.addMember / removeMember).
create table chat_conversation_members (
  conversation_id uuid not null references chat_conversations(id) on delete cascade,
  user_id uuid not null references employee_users(id),
  role text not null default 'member' check (role in ('admin', 'member')),
  last_read_at timestamptz,
  joined_at timestamptz not null default now(),
  hidden_at timestamptz,
  primary key (conversation_id, user_id)
);

-- "Which conversations is this user in" - the join side of the list query.
create index chat_conversation_members_user_idx on chat_conversation_members (user_id);
