-- Chat messages and task assignments (1:1 DM only, no group channels)
-- Single table with kind='message' or 'task'; Tasks tab queries via partial index on open tasks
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

-- Unread count
create index chat_messages_unread_idx on chat_messages (recipient_id) where read_at is null;
