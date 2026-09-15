# Glasafe Chat

This document covers only the chat feature: direct messages, task assignments, presence, unread counts, and conversation-list management.

## What the chat provides

- One-to-one employee conversations and named group conversations.
- Live direct messages with Socket.IO.
- Task assignment from a conversation or as a personal task.
- An open-task list with recipient-only completion.
- Unread counts per conversation and in total.
- Online/offline presence indicators.
- Browser notifications for incoming messages and tasks.
- A conversation list containing people the user has actually messaged.
- Per-user conversation dismissal without deleting message history.

The chat widget is injected into authenticated application pages by `frontend/js/chat.js`. It contains:

- **Chat** - recent conversations, a searchable employee picker, and the active thread.
- **Tasks** - tasks assigned to the current user, including personal tasks.
- **New task (+)** - opens the personal-task composer.

## Chat code layout

| Path | Responsibility |
|---|---|
| `backend/services/chatCore.js` | Supabase reads/writes and chat business rules |
| `backend/services/chatConversations.js` | Conversation membership, group/direct threads, pagination, unread state, and signed attachment URLs |
| `backend/services/socket.js` | Socket.IO authentication, rooms, presence, and live events |
| `backend/server.js` | Authenticated REST endpoints and Socket.IO server startup |
| `frontend/js/chat.js` | Chat widget, rendering, REST calls, Socket.IO listeners, and UI actions |
| `frontend/css/chat.css` | Chat widget, thread, task, badge, and presence styling |
| `backend/sql/create_chat_messages.sql` | Live message and task table plus indexes |
| `backend/sql/create_chat_completed_tasks.sql` | Completed-task archive and atomic completion RPC |
| `backend/sql/create_chat_hidden_conversations.sql` | Per-user conversation dismissal table |
| `backend/sql/create_chat_conversations.sql` | Direct/group conversation rows and denormalized sidebar preview |
| `backend/sql/create_chat_conversation_members.sql` | Membership, roles, read watermarks, and per-user hiding |
| `backend/sql/get_chat_unread_counts.sql` | Single-query unread-count RPC |
| `backend/sql/send_chat_message.sql` | Atomic text-message insert and sidebar-preview update |

Every authenticated page that exposes the shared chat widget loads `chat.css` and `chat.js`. The Socket.IO client is loaded lazily only when the Chat panel is opened.

## Data model

### `chat_messages`

This is the live table for both messages and tasks.

| Column | Description |
|---|---|
| `id` | UUID for the live chat item |
| `sender_id` | Employee who sent or assigned the item |
| `recipient_id` | Employee who receives it |
| `kind` | `message` or `task` |
| `body` | Message or task text |
| `task_status` | `open` or `done` for tasks; otherwise null |
| `read_at` | Timestamp when a recipient-side item was marked read |
| `created_at` | Creation timestamp |
| `completed_at` | Legacy/task completion timestamp when present |
| `conversation_id` | Direct or group conversation containing the item; null only for personal tasks or legacy rows |

Tasks remain in `chat_messages` while open. Completion moves them atomically to `chat_completed_tasks` and removes them from the live table, so completed tasks disappear from the Tasks tab and thread.

### `chat_completed_tasks`

This is an archive for completed tasks. It stores employee names as they were at completion time, the original task text and assignment timestamp, and the completion timestamp. It deliberately does not have a UI listing.

The `complete_chat_task(p_task_id, p_user_id)` Postgres function:

1. Locks the live task row with `FOR UPDATE`.
2. Confirms that it is a task and that the caller is its recipient.
3. Copies it to the archive.
4. Deletes it from `chat_messages`.
5. Returns archive data plus sender and recipient IDs for Socket.IO room notifications.

### `chat_hidden_conversations`

This stores `(user_id, peer_id, hidden_at)` for a conversation dismissed from one user's list. It never deletes messages. If a newer message arrives after `hidden_at`, the conversation automatically appears again.

This is retained only for legacy peer-based rows. Active conversation hiding uses `chat_conversation_members.hidden_at`.

## Message and task flows

### Sending a message

1. The user opens an existing conversation or selects an employee from the compose picker.
2. `chat.js` sends `message:send` over Socket.IO when connected.
3. If Socket.IO is unavailable, it sends `POST /api/chat/messages`.
4. `send_chat_message()` validates membership and atomically inserts the row plus updates the conversation preview (with a compatibility fallback until the RPC is installed).
5. Socket.IO emits `message:new` to both user rooms.
6. The recipient's thread, unread count, conversation preview, toast, and optional browser notification update.

### Assigning a task

1. The user enters task text in a thread and selects **Assign**, or uses the top-level **+** button for a personal task.
2. `chat.js` emits `task:assign`, or falls back to `POST /api/chat/tasks`.
3. `chatCore.assignTask()` inserts a `kind='task'`, `task_status='open'` row.
4. Socket.IO emits `task:new` to the recipient and, for another employee, the assigner's room.
5. The recipient sees the task in the thread and in the Tasks tab.

Personal tasks use the same employee as both sender and recipient. They are excluded from the conversation list but remain visible in the Tasks tab as **Personal**.

### Completing a task

Only the recipient can tick a task checkbox. Completion uses:

- Socket.IO `task:complete` while connected.
- `PATCH /api/chat/tasks/:id/complete` as the REST fallback.

The server calls `complete_chat_task`. Completion is atomic, and `task:updated` refreshes the thread and task list for both participants.

## Conversation behavior

`getConversationsForUser()` reads the user's conversation memberships and denormalized previews. Unread totals use `get_chat_unread_counts()` when installed, with a compatibility fallback. Results include:

- Peer ID and employee name.
- Last message text and timestamp.
- Whether the last item was sent by the current user.
- Whether the last item was a task.
- Unread count for that peer.
- Current online status.

The conversation list does not show the full employee directory. The directory is loaded only for the searchable compose picker.

Removing a conversation from the list calls `DELETE /api/chat/conversations/:peerId`. This records a dismissal for the current user only. Reopening the person from the compose picker loads the complete existing thread.

## REST API

All endpoints require the normal authenticated session cookie.

| Method | Endpoint | Purpose |
|---|---|---|
| `GET` | `/api/chat/directory` | Active employees other than the current user, with presence |
| `GET` | `/api/chat/conversations` | Current user's recent conversations, enriched with employee details and presence |
| `DELETE` | `/api/chat/conversations/:peerId` | Hide one conversation from the current user's list |
| `GET` | `/api/chat/conversations/:id/members` | Fetch members, only for a current member |
| `POST` | `/api/chat/conversations/:id/read` | Mark a current member's conversation read (REST fallback) |
| `GET` | `/api/chat/threads/:id` | Fetch a member's thread; supports `limit` and `before` query parameters |
| `GET` | `/api/chat/unread-count` | Return `totalUnread` and unread counts grouped by sender |
| `GET` | `/api/chat/tasks?scope=assigned-to-me` | Fetch open tasks assigned to the current user |
| `GET` | `/api/chat/tasks?scope=assigned-by-me` | Fetch open tasks assigned by the current user |
| `POST` | `/api/chat/messages` | Create a conversation message with `{ conversationId, body }` |
| `POST` | `/api/chat/tasks` | Create a task with `{ recipientId, body }` |
| `PATCH` | `/api/chat/tasks/:id/complete` | Complete a task as its recipient |

Successful responses generally use `{ success: true, data: ... }`. Validation and operation errors use `{ success: false, error: "..." }`.

## Socket.IO protocol

The browser connects with:

```js
io({ withCredentials: true })
```

The server authenticates the `glasafe_auth` cookie during the Socket.IO handshake. Each connected socket joins `user:<employeeId>`.

### Client-to-server events

| Event | Payload | Purpose |
|---|---|---|
| `message:send` | `{ conversationId, body }` | Send a conversation message |
| `task:assign` | `{ recipientId, body }` | Assign an open task |
| `task:complete` | `{ taskId }` | Complete a task as the recipient |
| `thread:read` | `{ conversationId }` | Mark the current member's conversation read |

The first three events accept acknowledgement callbacks shaped like:

```js
{ success: true, data: result }
```

or:

```js
{ success: false, error: "reason" }
```

### Server-to-client events

| Event | Payload | Purpose |
|---|---|---|
| `message:new` | Inserted `chat_messages` row | Patch the open thread/sidebar and update unread state locally |
| `task:new` | Inserted task row | Refresh task list and notify the recipient |
| `task:updated` | Archived task plus routing IDs | Remove a completed task from live views |
| `unread:sync` | `{ totalUnread, byConversation }` | Synchronize unread badges |
| `presence:update` | `{ userId, online }` | Update directory and conversation presence |

Presence is tracked in memory with a map of connected socket IDs. A user is online while at least one socket is connected.

## Database setup

The chat SQL files are applied manually in the Supabase SQL editor:

1. Run the existing conversation/table SQL in its documented order: `create_chat_conversations.sql`, `create_chat_conversation_members.sql`, then `create_chat_messages.sql`.
2. Run the attachment SQL files and the existing `create_chat_completed_tasks.sql` function setup.
3. Run `get_chat_unread_counts.sql`.
4. Run `send_chat_message.sql`.
5. Set the `GlasafeOPS` Storage bucket private (or create a private bucket and set `CHAT_ATTACHMENT_BUCKET` in Render). Chat responses now use five-minute signed URLs.

The SQL must be applied before using the optimized paths. Editing the files in the repository does not update the live database automatically. Keep the Storage bucket private before considering attachment access protected.

The optional backfill at the bottom of `create_chat_completed_tasks.sql` moves legacy rows where `kind='task'` and `task_status='done'` into the archive. It deletes those live rows, so it should only be run deliberately.

## Local verification

From `backend/`:

```bash
npm test
```

The chat-specific runtime is exercised through the backend chat services and the page-level chat widget. For live behavior, sign in with an active employee account, open the Chat control on an authenticated page, and verify:

- The employee directory loads in the compose picker.
- A message appears in both participants' threads.
- Unread counts clear when a thread is opened.
- Assigned tasks appear for the recipient.
- Completing a task removes it from live views and archives it.
- Dismissing a conversation hides it only for the current user.
- A new message restores a dismissed conversation.
