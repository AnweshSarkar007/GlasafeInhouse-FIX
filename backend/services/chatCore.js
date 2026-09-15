// 1:1 chat data layer. Tasks (sendMessage/assignTask/completeTask/getTasks)
// and the directory (getDirectory) stay owned by this file - tasks are
// explicitly 1:1-only per the group-messaging migration, so nothing about
// them changes. getConversations/getThreadMessages/getUnreadCounts/
// hideConversation below are the pre-migration peer-pair implementations;
// server.js no longer calls them (see services/chatConversations.js for the
// conversation_id-based replacements), but they are left in place rather than
// deleted for rollback safety, since backend/sql/*.sql is applied manually
// and a revert should not require a schema change.
//
// A task may carry one image (assigned from a 1:1 composer with a staged
// image). It reuses chat_messages' attachment_* columns - the same ones an
// attachment message uses - so task rows need no schema of their own.
const { supabase } = require("./authCore");
const { attachmentSignedUrl } = require("./chatConversations");

const TASK_SELECT = "id, sender_id, recipient_id, conversation_id, kind, body, task_status, created_at, completed_at, linked_order_id, completion_note, acknowledged_at, attachment_path, attachment_name, attachment_type, attachment_size";

async function sendMessage(senderId, recipientId, body) {
  if (typeof body !== "string" || !body.trim()) throw new Error("Message body is required");
  if (body.length > 4000) throw new Error("Message body must be 4000 characters or fewer");
  if (!recipientId) throw new Error("Recipient is required");

  const { data, error } = await supabase
    .from("chat_messages")
    .insert({
      sender_id: senderId,
      recipient_id: recipientId,
      kind: "message",
      body: body.trim()
    })
    .select()
    .single();

  if (error) throw error;
  return data;
}

// conversationId is optional and purely cosmetic: it lets a task assigned
// from an open 1:1 thread (chat.js's Assign Task button) still render inline
// in that thread's message list, the way it did before the group-messaging
// migration split getThreadMessages() over to filtering by conversation_id.
// Tasks stay 1:1-only regardless - recipientId is still the sole assignee,
// and a personal task (savePersonalTask) passes no conversationId at all.
//
// attachment ({ path, name, type, size }) makes the text optional: an
// image-only task stores body "" rather than null, the same way
// sendAttachmentMessage does, so it keeps satisfying the `not null` check on
// both chat_messages and chat_completed_tasks.
async function assignTask(senderId, recipientId, body, conversationId = null, attachment = null, linkedOrderId = null) {
  if (body != null && typeof body !== "string") throw new Error("Task body must be text");
  if (typeof body === "string" && body.length > 4000) throw new Error("Task body must be 4000 characters or fewer");
  const trimmed = (body || "").trim();
  if (!trimmed && !attachment) throw new Error("Task body is required");
  if (!recipientId) throw new Error("Recipient is required");

  let normalizedOrderId = linkedOrderId == null ? null : String(linkedOrderId).trim();
  if (normalizedOrderId) {
    const { data: order, error: orderError } = await supabase
      .from("master_orders")
      .select("order_id_clean")
      .eq("order_id_clean", normalizedOrderId)
      .maybeSingle();
    if (orderError) throw orderError;
    if (!order) throw new Error("The linked order was not found");
    normalizedOrderId = order.order_id_clean;
  }

  const row = {
    sender_id: senderId,
    recipient_id: recipientId,
    conversation_id: conversationId,
    kind: "task",
    task_status: "open",
    body: trimmed,
    linked_order_id: normalizedOrderId
  };
  if (attachment) {
    row.attachment_path = attachment.path;
    row.attachment_name = attachment.name || null;
    row.attachment_type = attachment.type || null;
    row.attachment_size = attachment.size || null;
  }

  const { data, error } = await supabase
    .from("chat_messages")
    .insert(row)
    .select(TASK_SELECT)
    .single();

  if (error) throw error;
  return data;
}

// Archiving is an insert plus a delete, which supabase-js cannot do in one
// transaction - so the whole move lives in a Postgres function. The three
// authorization checks moved in there with it.
async function completeTask(taskId, userId, completionNote = null) {
  const { data, error } = await supabase.rpc("complete_chat_task", {
    p_task_id: taskId,
    p_user_id: userId,
    p_completion_note: completionNote == null ? null : String(completionNote).slice(0, 4000)
  });

  // Surface the Postgres exception text ("Not a task" / "Unauthorized" /
  // "Task not found") rather than a generic RPC failure.
  if (error) throw new Error(error.message);
  if (!data) throw new Error("Task not found");
  return data;
}

async function acknowledgeTask(taskId, userId) {
  const { data, error } = await supabase.rpc("acknowledge_chat_task", {
    p_task_id: taskId,
    p_user_id: userId
  });
  if (error) throw new Error(error.message);
  if (!data) throw new Error("Task not found");
  return data;
}

function threadFilter(userId, peerId) {
  return `and(sender_id.eq.${userId},recipient_id.eq.${peerId}),and(sender_id.eq.${peerId},recipient_id.eq.${userId})`;
}

async function markThreadRead(userId, peerId) {
  const { error } = await supabase
    .from("chat_messages")
    .update({ read_at: new Date().toISOString() })
    .or(threadFilter(userId, peerId))
    .is("read_at", null);

  if (error) throw error;
}

async function getThreadMessages(userId, peerId, { limit = 50, before = null } = {}) {
  let query = supabase
    .from("chat_messages")
    .select("*")
    .or(threadFilter(userId, peerId))
    .order("created_at", { ascending: false })
    .limit(limit);

  if (before) {
    query = query.lt("created_at", before);
  }

  const { data, error } = await query;

  if (error) throw error;
  return (data || []).reverse();
}

async function getUnreadCounts(userId) {
  const { data: allUnread, error: allError } = await supabase
    .from("chat_messages")
    .select("sender_id")
    .eq("recipient_id", userId)
    .neq("sender_id", userId)
    .is("read_at", null);

  if (allError) throw allError;

  const unreadByPeer = {};
  let totalUnread = 0;
  for (const msg of allUnread || []) {
    unreadByPeer[msg.sender_id] = (unreadByPeer[msg.sender_id] || 0) + 1;
    totalUnread++;
  }

  return { totalUnread, byPeer: unreadByPeer };
}

async function getTasks(userId, { assignedToMe = true, scope = null } = {}) {
  const taskScope = scope || (assignedToMe ? "assigned-to-me" : "others");
  let query = supabase
    .from("chat_messages")
    .select(TASK_SELECT)
    .eq("kind", "task")
    .order("created_at", { ascending: false });

  if (taskScope === "self") {
    query = query.eq("sender_id", userId).eq("recipient_id", userId).eq("task_status", "open");
  } else if (taskScope === "assigned-to-me") {
    query = query.eq("recipient_id", userId).neq("sender_id", userId).eq("task_status", "open");
  } else if (taskScope === "others") {
    query = query.eq("sender_id", userId).neq("recipient_id", userId);
  } else {
    throw new Error("Invalid task scope");
  }

  const { data, error } = await query;

  if (error) throw error;
  // Same read-time URL build as chatConversations.getThreadMessages - without
  // it the Tasks tab would show an image task as "Attachment unavailable".
  return Promise.all((data || []).map(async (row) =>
    row.attachment_path ? { ...row, attachment_url: await attachmentSignedUrl(row.attachment_path) } : row
  ));
}

// Hides a conversation from this user's list only. Deletes no messages -
// re-opening the thread through the compose picker shows the full history.
async function hideConversation(userId, peerId) {
  if (!peerId) throw new Error("Peer is required");

  const { error } = await supabase
    .from("chat_hidden_conversations")
    .upsert(
      { user_id: userId, peer_id: peerId, hidden_at: new Date().toISOString() },
      { onConflict: "user_id,peer_id" }
    );

  if (error) throw error;
}

async function getHiddenConversations(userId) {
  const { data, error } = await supabase
    .from("chat_hidden_conversations")
    .select("peer_id, hidden_at")
    .eq("user_id", userId);

  if (error) throw error;

  const hiddenAtByPeer = new Map();
  for (const row of data || []) hiddenAtByPeer.set(row.peer_id, row.hidden_at);
  return hiddenAtByPeer;
}

// One row per person the user has actually exchanged messages with, most
// recently messaged first. Folded in Node rather than SQL so this needs no
// manually-applied migration.
const CONVERSATION_SCAN_LIMIT = 500;

async function getConversations(userId) {
  // The message scan and the hidden-conversations lookup are independent -
  // run them concurrently instead of waiting on one round-trip then the next.
  const [{ data, error }, hiddenAtByPeer] = await Promise.all([
    supabase
      .from("chat_messages")
      .select("id, sender_id, recipient_id, kind, body, created_at, read_at")
      .or(`sender_id.eq.${userId},recipient_id.eq.${userId}`)
      .order("created_at", { ascending: false })
      .limit(CONVERSATION_SCAN_LIMIT),
    getHiddenConversations(userId)
  ]);

  if (error) throw error;

  // Rows arrive newest-first and a Map keeps insertion order, so the first
  // sighting of a peer is their last message and the result needs no re-sort.
  const byPeer = new Map();
  for (const msg of data || []) {
    const peerId = msg.sender_id === userId ? msg.recipient_id : msg.sender_id;
    // sender === recipient === userId is a personal task, not a conversation.
    if (peerId === userId) continue;

    if (!byPeer.has(peerId)) {
      byPeer.set(peerId, {
        peerId,
        lastMessage: msg.body,
        lastMessageAt: msg.created_at,
        lastFromMe: msg.sender_id === userId,
        lastKind: msg.kind,
        unread: 0
      });
    }
    if (msg.recipient_id === userId && msg.sender_id !== userId && !msg.read_at) {
      byPeer.get(peerId).unread++;
    }
  }

  // Drop peers hidden by this user, but only while their last message predates
  // the dismissal - any newer traffic brings the conversation back.
  return [...byPeer.values()].filter((convo) => {
    const hiddenAt = hiddenAtByPeer.get(convo.peerId);
    return !hiddenAt || new Date(convo.lastMessageAt) > new Date(hiddenAt);
  });
}

async function getDirectory(userId) {
  const { data, error } = await supabase
    .from("employee_users")
    .select("id, employee_name, designation")
    .eq("is_active", true)
    .neq("id", userId)
    .order("employee_name");

  if (error) throw error;
  return data || [];
}

module.exports = {
  sendMessage,
  assignTask,
  completeTask,
  acknowledgeTask,
  markThreadRead,
  getThreadMessages,
  getUnreadCounts,
  getTasks,
  getConversations,
  hideConversation,
  getDirectory
};
