-- Adds order linkage and review metadata to the existing task rows.
-- No new table is required. Apply in Supabase SQL Editor after the chat
-- message/archive tables exist and before deploying the task UI.

alter table chat_messages add column if not exists linked_order_id text;
alter table chat_messages add column if not exists completion_note text;
alter table chat_messages add column if not exists acknowledged_at timestamptz;

alter table chat_completed_tasks add column if not exists sender_id uuid references employee_users(id);
alter table chat_completed_tasks add column if not exists recipient_id uuid references employee_users(id);
alter table chat_completed_tasks add column if not exists linked_order_id text;
alter table chat_completed_tasks add column if not exists completion_note text;
alter table chat_completed_tasks add column if not exists acknowledged_at timestamptz;

create index if not exists chat_messages_open_tasks_recipient_order_idx
  on chat_messages (recipient_id, linked_order_id, created_at desc)
  where kind = 'task' and task_status = 'open';

create index if not exists chat_messages_sender_tasks_status_idx
  on chat_messages (sender_id, task_status, created_at desc)
  where kind = 'task';

create index if not exists chat_completed_tasks_order_idx
  on chat_completed_tasks (linked_order_id, completed_at desc);

-- Completing a personal task archives it immediately. A task assigned to another
-- person remains in chat_messages as done until its assigner acknowledges it,
-- so the assigner can review the completion note.
create or replace function complete_chat_task(
  p_task_id uuid,
  p_user_id uuid,
  p_completion_note text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_task chat_messages%rowtype;
  v_sender_name text;
  v_recipient_name text;
  v_archived chat_completed_tasks%rowtype;
  v_note text := nullif(left(coalesce(p_completion_note, ''), 4000), '');
begin
  select * into v_task
  from chat_messages
  where id = p_task_id
  for update;

  if not found then raise exception 'Task not found'; end if;
  if v_task.kind <> 'task' then raise exception 'Not a task'; end if;
  if v_task.recipient_id <> p_user_id then raise exception 'Unauthorized'; end if;
  if v_task.task_status = 'done' then return to_jsonb(v_task); end if;

  if v_task.sender_id <> v_task.recipient_id then
    update chat_messages
    set task_status = 'done', completed_at = coalesce(completed_at, now()), completion_note = v_note
    where id = p_task_id
    returning * into v_task;
    return to_jsonb(v_task);
  end if;

  select employee_name into v_sender_name from employee_users where id = v_task.sender_id;
  select employee_name into v_recipient_name from employee_users where id = v_task.recipient_id;

  insert into chat_completed_tasks (
    source_message_id, sender_id, recipient_id, sender_name, recipient_name,
    completed_by_name, body, assigned_at, completed_at, acknowledged_at,
    linked_order_id, completion_note, attachment_path, attachment_name, attachment_type
  )
  values (
    v_task.id, v_task.sender_id, v_task.recipient_id,
    coalesce(v_sender_name, 'Unknown'), coalesce(v_recipient_name, 'Unknown'),
    coalesce(v_recipient_name, 'Unknown'), v_task.body, v_task.created_at,
    coalesce(v_task.completed_at, now()), now(), v_task.linked_order_id, v_note,
    v_task.attachment_path, v_task.attachment_name, v_task.attachment_type
  )
  returning * into v_archived;

  delete from chat_messages where id = p_task_id;

  return jsonb_build_object(
    'id', v_archived.id, 'source_message_id', v_archived.source_message_id,
    'sender_id', v_task.sender_id, 'recipient_id', v_task.recipient_id,
    'body', v_archived.body, 'task_status', 'done',
    'created_at', v_task.created_at, 'completed_at', v_archived.completed_at,
    'acknowledged_at', v_archived.acknowledged_at,
    'linked_order_id', v_archived.linked_order_id,
    'completion_note', v_archived.completion_note,
    'attachment_path', v_archived.attachment_path,
    'attachment_name', v_archived.attachment_name,
    'attachment_type', v_archived.attachment_type
  );
end;
$$;

create or replace function acknowledge_chat_task(p_task_id uuid, p_user_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_task chat_messages%rowtype;
  v_sender_name text;
  v_recipient_name text;
  v_archived chat_completed_tasks%rowtype;
begin
  select * into v_task
  from chat_messages
  where id = p_task_id
  for update;

  if not found then raise exception 'Task not found'; end if;
  if v_task.kind <> 'task' or v_task.task_status <> 'done' then raise exception 'Task is not awaiting acknowledgement'; end if;
  if v_task.sender_id <> p_user_id or v_task.sender_id = v_task.recipient_id then raise exception 'Unauthorized'; end if;

  select employee_name into v_sender_name from employee_users where id = v_task.sender_id;
  select employee_name into v_recipient_name from employee_users where id = v_task.recipient_id;

  insert into chat_completed_tasks (
    source_message_id, sender_id, recipient_id, sender_name, recipient_name,
    completed_by_name, body, assigned_at, completed_at, acknowledged_at,
    linked_order_id, completion_note, attachment_path, attachment_name, attachment_type
  )
  values (
    v_task.id, v_task.sender_id, v_task.recipient_id,
    coalesce(v_sender_name, 'Unknown'), coalesce(v_recipient_name, 'Unknown'),
    coalesce(v_recipient_name, 'Unknown'), v_task.body, v_task.created_at,
    coalesce(v_task.completed_at, now()), now(), v_task.linked_order_id,
    v_task.completion_note, v_task.attachment_path, v_task.attachment_name, v_task.attachment_type
  )
  returning * into v_archived;

  delete from chat_messages where id = p_task_id;

  return jsonb_build_object(
    'id', v_archived.id, 'source_message_id', v_archived.source_message_id,
    'sender_id', v_task.sender_id, 'recipient_id', v_task.recipient_id,
    'body', v_archived.body, 'task_status', 'done',
    'created_at', v_task.created_at, 'completed_at', v_archived.completed_at,
    'acknowledged_at', v_archived.acknowledged_at,
    'linked_order_id', v_archived.linked_order_id,
    'completion_note', v_archived.completion_note,
    'attachment_path', v_archived.attachment_path,
    'attachment_name', v_archived.attachment_name,
    'attachment_type', v_archived.attachment_type
  );
end;
$$;

revoke all on function public.complete_chat_task(uuid, uuid) from public, anon, authenticated;
revoke all on function public.complete_chat_task(uuid, uuid, text) from public, anon, authenticated;
grant execute on function public.complete_chat_task(uuid, uuid, text) to service_role;
revoke all on function public.acknowledge_chat_task(uuid, uuid) from public, anon, authenticated;
grant execute on function public.acknowledge_chat_task(uuid, uuid) to service_role;
