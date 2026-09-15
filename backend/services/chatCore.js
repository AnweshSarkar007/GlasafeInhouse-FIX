const { supabase } = require("./authCore");

async function sendMessage(senderId, recipientId, body) {
  if (!body || !body.trim()) throw new Error("Message body is required");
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

async function assignTask(senderId, recipientId, body) {
  if (!body || !body.trim()) throw new Error("Task body is required");
  if (!recipientId) throw new Error("Recipient is required");

  const { data, error } = await supabase
    .from("chat_messages")
    .insert({
      sender_id: senderId,
      recipient_id: recipientId,
      kind: "task",
      task_status: "open",
      body: body.trim()
    })
    .select()
    .single();

  if (error) throw error;
  return data;
}

// Archiving is an insert plus a delete, which supabase-js cannot do in one
// transaction - so the whole move lives in a Postgres function. The three
// authorization checks moved in there with it.
async function completeTask(taskId, userId) {
  const { data, error } = await supabase.rpc("complete_chat_task", {
    p_task_id: taskId,
    p_user_id: userId
  });

  // Surface the Postgres exception text ("Not a task" / "Unauthorized" /
  // "Task not found") rather than a generic RPC failure.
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

async function getTasks(userId, { assignedToMe = true } = {}) {
  // Completed tasks are archived and deleted, so everything live is open.
  let query = supabase
    .from("chat_messages")
    .select("*")
    .eq("kind", "task")
    .eq("task_status", "open")
    .order("created_at", { ascending: false });

  if (assignedToMe) {
    query = query.eq("recipient_id", userId);
  } else {
    query = query.eq("sender_id", userId);
  }

  const { data, error } = await query;

  if (error) throw error;
  return data || [];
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
  const { data, error } = await supabase
    .from("chat_messages")
    .select("id, sender_id, recipient_id, kind, body, created_at, read_at")
    .or(`sender_id.eq.${userId},recipient_id.eq.${userId}`)
    .order("created_at", { ascending: false })
    .limit(CONVERSATION_SCAN_LIMIT);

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
  const hiddenAtByPeer = await getHiddenConversations(userId);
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
  markThreadRead,
  getThreadMessages,
  getUnreadCounts,
  getTasks,
  getConversations,
  hideConversation,
  getDirectory
};
