-- Archive of completed chat tasks.
-- Ticking a task removes it from chat_messages entirely (gone from the Tasks tab
-- and from the chat thread) and writes the record here. This table has no UI --
-- it is written by complete_chat_task() and read from the Supabase SQL editor.
--
-- People are stored as names, not ids: the archive reads as plain text with no
-- joins, and it captures who someone was AT THE TIME. The trade-off is that
-- there is no foreign key back to employee_users and a later rename will not
-- propagate here.
create table chat_completed_tasks (
  id bigint generated always as identity primary key,   -- 1, 2, 3...
  source_message_id uuid not null unique,               -- the original chat_messages.id
  sender_name text not null,                            -- who assigned it
  recipient_name text not null,                         -- who it was assigned to
  completed_by_name text not null,                      -- always equals recipient_name today
  body text not null,
  assigned_at timestamptz not null,                     -- the original created_at
  completed_at timestamptz not null default now(),
  -- image tasks only (see add_chat_completed_task_attachments.sql); null for text tasks
  attachment_path text,                                 -- Storage object key, not a URL
  attachment_name text,
  attachment_type text
);

create index chat_completed_tasks_recipient_idx on chat_completed_tasks (recipient_name, completed_at desc);
create index chat_completed_tasks_completed_idx on chat_completed_tasks (completed_at desc);

-- Archive a task and delete it from chat_messages, atomically.
--
-- Returns jsonb rather than the table row on purpose: the caller (services/socket.js)
-- needs sender_id and recipient_id to pick the two user rooms to notify, and those
-- columns deliberately do not exist on the archive table. They are returned for
-- routing only and are never stored.
create or replace function complete_chat_task(p_task_id uuid, p_user_id uuid)
returns jsonb
language plpgsql
as $$
declare
  v_task chat_messages%rowtype;
  v_sender_name text;
  v_recipient_name text;
  v_archived chat_completed_tasks%rowtype;
begin
  -- FOR UPDATE holds the row for the transaction, so a double-tick cannot
  -- archive the same task twice.
  select * into v_task
  from chat_messages
  where id = p_task_id
  for update;

  if not found then
    raise exception 'Task not found';
  end if;

  if v_task.kind <> 'task' then
    raise exception 'Not a task';
  end if;

  if v_task.recipient_id <> p_user_id then
    raise exception 'Unauthorized';
  end if;

  select employee_name into v_sender_name from employee_users where id = v_task.sender_id;
  select employee_name into v_recipient_name from employee_users where id = v_task.recipient_id;

  -- The attachment_* columns must already exist on chat_completed_tasks - run
  -- add_chat_completed_task_attachments.sql before re-running this function.
  insert into chat_completed_tasks (
    source_message_id, sender_name, recipient_name, completed_by_name, body, assigned_at,
    attachment_path, attachment_name, attachment_type
  )
  values (
    v_task.id,
    coalesce(v_sender_name, 'Unknown'),
    coalesce(v_recipient_name, 'Unknown'),
    coalesce(v_recipient_name, 'Unknown'),
    v_task.body,
    v_task.created_at,
    v_task.attachment_path,
    v_task.attachment_name,
    v_task.attachment_type
  )
  returning * into v_archived;

  delete from chat_messages where id = p_task_id;

  return jsonb_build_object(
    'id', v_archived.id,
    'source_message_id', v_archived.source_message_id,
    'sender_name', v_archived.sender_name,
    'recipient_name', v_archived.recipient_name,
    'completed_by_name', v_archived.completed_by_name,
    'body', v_archived.body,
    'assigned_at', v_archived.assigned_at,
    'completed_at', v_archived.completed_at,
    -- routing only, not stored
    'sender_id', v_task.sender_id,
    'recipient_id', v_task.recipient_id
  );
end;
$$;


-- ---------------------------------------------------------------------------
-- OPTIONAL ONE-TIME BACKFILL -- DELETES PRODUCTION ROWS. Read before running.
--
-- Tasks completed before this change are still sitting in chat_messages with
-- task_status = 'done', and will keep rendering in chat threads. This moves them
-- into the archive and removes them. Run it only if you want that cleanup.
-- ---------------------------------------------------------------------------
-- insert into chat_completed_tasks (
--   source_message_id, sender_name, recipient_name, completed_by_name, body, assigned_at, completed_at
-- )
-- select
--   m.id,
--   coalesce(s.employee_name, 'Unknown'),
--   coalesce(r.employee_name, 'Unknown'),
--   coalesce(r.employee_name, 'Unknown'),
--   m.body,
--   m.created_at,
--   coalesce(m.completed_at, now())
-- from chat_messages m
-- left join employee_users s on s.id = m.sender_id
-- left join employee_users r on r.id = m.recipient_id
-- where m.kind = 'task' and m.task_status = 'done'
-- on conflict (source_message_id) do nothing;
--
-- delete from chat_messages where kind = 'task' and task_status = 'done';
