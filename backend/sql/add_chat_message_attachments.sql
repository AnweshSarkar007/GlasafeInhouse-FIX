-- Adds attachment support to chat_messages (PDF/CSV/image uploads from the chat composer).
--
-- Storage: files live in the private Supabase Storage bucket "GlasafeOPS"
-- (created manually in the Supabase dashboard), under the key prefix
-- chat-attachments/<conversation_id>/<uuid>-<filename>. The backend uploads with
-- the service-role key; reads use five-minute signed URLs (see
-- attachmentSignedUrl() in backend/services/chatConversations.js).
--
-- attachment_path is the bucket-relative object key, not a URL, so a bucket or
-- project move only means changing ATTACHMENT_BUCKET in code - no row rewrite.
--
-- BUCKET SETTING (dashboard, not SQL): the bucket's "Allowed MIME types" must
-- include every type in CHAT_ATTACHMENT_TYPES (backend/services/chatConversations.js)
-- or Storage rejects the upload even though the app allowed it. As of 2026-09-11
-- that list is images, application/pdf, text/csv, application/vnd.ms-excel and
-- application/vnd.openxmlformats-officedocument.spreadsheetml.sheet (.xlsx, added
-- 2026-09-11). Adding a new chat attachment type means adding it here too.
--
-- Set the bucket to private in the Supabase dashboard. The backend returns
-- five-minute signed URLs only after checking conversation membership.
-- `if not exists` so the file is safe to re-run on a DB that already has them.
alter table chat_messages add column if not exists attachment_path text;
alter table chat_messages add column if not exists attachment_name text;
alter table chat_messages add column if not exists attachment_type text;
alter table chat_messages add column if not exists attachment_size bigint;
