-- Fixes a performance bug in chat_messages_thread_idx: it is a functional
-- index on (least(sender_id,recipient_id), greatest(sender_id,recipient_id),
-- created_at), but chatCore.js queries with a plain OR of raw-column ANDs
-- (see threadFilter() in backend/services/chatCore.js) and getConversations()
-- filters with a plain OR on sender_id/recipient_id. Neither query shape can
-- use a functional index, so both fell back to a full sequential scan of
-- chat_messages that got slower as the table grew - that was the chat
-- system's actual "why is this slow" cause.
--
-- Replace it with two plain composite indexes that match the real query
-- shapes exactly:
--   - (sender_id, recipient_id, created_at) matches the sender_id.eq / -
--     recipient_id.eq AND-branch used in threadFilter(), and its leading
--     column alone matches the sender_id.eq branch of getConversations()'s OR.
--   - (recipient_id, sender_id, created_at) matches the mirrored AND-branch,
--     and its leading column matches getConversations()'s recipient_id.eq
--     branch and getUnreadCounts()/markThreadRead()'s recipient_id lookups.
--
-- Apply manually in the Supabase SQL editor per this repo's convention
-- (backend/sql/ is not auto-applied - see CLAUDE.md's Database section).

drop index if exists chat_messages_thread_idx;

create index chat_messages_sender_recipient_created_idx
  on chat_messages (sender_id, recipient_id, created_at);

create index chat_messages_recipient_sender_created_idx
  on chat_messages (recipient_id, sender_id, created_at);
