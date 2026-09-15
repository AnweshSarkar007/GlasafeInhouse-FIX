-- Lets the task archive keep the image an image task was assigned with.
--
-- A chat task can carry one image (chat_messages' existing attachment_* columns,
-- see add_chat_message_attachments.sql). complete_chat_task() now copies that
-- reference into the archive row so it is not lost when the live task is deleted.
-- attachment_path is the bucket-relative object key in the "GlasafeOPS" Storage
-- bucket, not a URL - same rationale as on chat_messages.
--
-- RUN ORDER (manual, Supabase SQL editor):
--   0. add_chat_message_attachments.sql, if not already applied - the updated
--      function reads v_task.attachment_* off chat_messages%rowtype and will
--      not compile without those columns (image tasks themselves need them too)
--   1. this file
--   2. the `create or replace function complete_chat_task` block in
--      create_chat_completed_tasks.sql
-- Running 2 before 1 fails every task completion, because the updated function
-- inserts into these columns. Text-only tasks simply archive nulls here.
alter table chat_completed_tasks add column if not exists attachment_path text;
alter table chat_completed_tasks add column if not exists attachment_name text;
alter table chat_completed_tasks add column if not exists attachment_type text;
