-- Per-user dismissal of a conversation from the chat list.
--
-- This hides a person from YOUR "Messages" list only. It deletes nothing from
-- chat_messages -- reopen the thread through the compose picker and the whole
-- history is still there.
--
-- hidden_at is a timestamp rather than a boolean on purpose: getConversations
-- hides a peer only while their last message is older than hidden_at, so any
-- new message in either direction brings the conversation back automatically.
create table chat_hidden_conversations (
  user_id uuid not null references employee_users(id),   -- whose list it is hidden from
  peer_id uuid not null references employee_users(id),   -- who was hidden
  hidden_at timestamptz not null default now(),
  primary key (user_id, peer_id)
);

-- The list is read per user on every conversations fetch.
create index chat_hidden_conversations_user_idx on chat_hidden_conversations (user_id);
