// Group-aware chat data layer. Sits alongside chatCore.js rather than
// replacing it: chatCore.js keeps owning the 1:1 task path (sendMessage,
// assignTask, completeTask, getTasks, getDirectory), which is out of scope
// for the group-messaging migration - see chatCore.js's own header once
// updated. Everything here is keyed by chat_conversations.id, not a peer id.
const { supabase } = require("./authCore");

// Private bucket (created/configured by hand in the Supabase dashboard, same
// "applied manually" convention as backend/sql/*.sql). Object keys are still
// namespaced under chat-attachments/ and random-UUID-prefixed (see server.js).
const ATTACHMENT_BUCKET = process.env.CHAT_ATTACHMENT_BUCKET || "GlasafeOPS";
const ATTACHMENT_KEY_PREFIX = "chat-attachments";

// Everything the chat accepts as an attachment - and, since every one of
// these can also be assigned as a 1:1 task, as a task file. Mirrors
// ALLOWED_ATTACHMENT_TYPES in frontend/js/chat.js. The GlasafeOPS bucket's
// "Allowed MIME types" setting must include all of these too, or Storage
// refuses the upload (see add_chat_message_attachments.sql).
const XLSX_TYPE = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";
const CHAT_ATTACHMENT_TYPES = new Set([
  "application/pdf",
  "text/csv",
  "application/vnd.ms-excel",
  XLSX_TYPE,
  "image/png",
  "image/jpeg",
  "image/gif",
  "image/webp"
]);
const CHAT_ATTACHMENT_TYPE_BY_EXTENSION = {
  pdf: "application/pdf",
  csv: "text/csv",
  xls: "application/vnd.ms-excel",
  xlsx: XLSX_TYPE,
  png: "image/png",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  gif: "image/gif",
  webp: "image/webp"
};

// The MIME type to store an upload under, or null if it isn't allowed.
// Browsers on Windows often send a CSV/Excel file as application/octet-stream,
// text/plain or with no type at all (it depends on what's installed), so an
// unrecognised type falls back to the file extension. Pure - unit-tested in
// test/chatConversations.test.js.
function chatAttachmentType(mimetype, filename) {
  const type = String(mimetype || "").toLowerCase();
  if (CHAT_ATTACHMENT_TYPES.has(type)) return type;
  const ext = String(filename || "").toLowerCase().split(".").pop();
  return CHAT_ATTACHMENT_TYPE_BY_EXTENSION[ext] || null;
}

// least/greatest of the two user ids, colon-joined - matches the dm_key
// backfill in create_chat_messages.sql exactly (Postgres uuid comparison is
// byte order on the canonical lowercase text form, same as a JS string `<`
// on the same strings, so both sides agree on which id comes first).
function dmKey(userIdA, userIdB) {
  return userIdA < userIdB ? `${userIdA}:${userIdB}` : `${userIdB}:${userIdA}`;
}

// A conversation stays hidden only while its last message predates the
// member's own dismissal - the same timestamp-not-boolean trick
// chat_hidden_conversations already used, applied per membership row instead
// of per peer. Pulled out as a pure function (no I/O) so it is unit-testable
// without a live Supabase connection - see test/chatConversations.test.js.
function isConversationVisible(convo, membership) {
  if (!membership || !membership.hidden_at || !convo.last_message_at) return true;
  return new Date(convo.last_message_at) > new Date(membership.hidden_at);
}

async function requireMembership(conversationId, userId) {
  const { data, error } = await supabase
    .from("chat_conversation_members")
    .select("role")
    .eq("conversation_id", conversationId)
    .eq("user_id", userId)
    .maybeSingle();

  if (error) throw error;
  if (!data) throw new Error("Not a member of this conversation");
  return data.role;
}

// Tasks are deliberately 1:1-only. Keep this check shared by REST and
// Socket.IO so a task cannot be attached to an arbitrary group/thread.
async function requireDirectConversation(conversationId, senderId, recipientId) {
  if (!conversationId) throw new Error("Conversation is required");
  const { data: conversation, error: conversationError } = await supabase
    .from("chat_conversations")
    .select("is_group")
    .eq("id", conversationId)
    .maybeSingle();
  if (conversationError) throw conversationError;
  if (!conversation || conversation.is_group) throw new Error("Tasks are only available in direct conversations");
  const { data: members, error: membersError } = await supabase
    .from("chat_conversation_members")
    .select("user_id")
    .eq("conversation_id", conversationId)
    .in("user_id", [senderId, recipientId]);
  if (membersError) throw membersError;
  const memberIds = new Set((members || []).map((row) => row.user_id));
  if (!memberIds.has(senderId) || !memberIds.has(recipientId)) {
    throw new Error("Both task participants must belong to the conversation");
  }
}

// Get-or-create a 1:1 conversation. dm_key's unique index makes this safe
// under a concurrent double-click: the loser of the insert race just re-reads
// the winner's row instead of erroring.
async function createDirectConversation(userId, peerId) {
  if (!peerId) throw new Error("Peer is required");
  if (peerId === userId) throw new Error("Cannot start a direct conversation with yourself");

  const key = dmKey(userId, peerId);

  const { data: existing, error: findError } = await supabase
    .from("chat_conversations")
    .select("*")
    .eq("dm_key", key)
    .maybeSingle();
  if (findError) throw findError;
  if (existing) {
    const { error: ensureError } = await supabase.from("chat_conversation_members").upsert([
      { conversation_id: existing.id, user_id: userId },
      { conversation_id: existing.id, user_id: peerId }
    ], { onConflict: "conversation_id,user_id", ignoreDuplicates: true });
    if (ensureError) throw ensureError;
    return existing;
  }

  const { data: created, error: insertError } = await supabase
    .from("chat_conversations")
    .insert({ is_group: false, dm_key: key, created_by: userId })
    .select()
    .single();

  if (insertError) {
    if (insertError.code === "23505") {
      const { data: raceWinner, error: raceError } = await supabase
        .from("chat_conversations")
        .select("*")
        .eq("dm_key", key)
        .single();
      if (raceError) throw raceError;
      const { error: ensureError } = await supabase.from("chat_conversation_members").upsert([
        { conversation_id: raceWinner.id, user_id: userId },
        { conversation_id: raceWinner.id, user_id: peerId }
      ], { onConflict: "conversation_id,user_id", ignoreDuplicates: true });
      if (ensureError) throw ensureError;
      return raceWinner;
    }
    throw insertError;
  }

  const { error: membersError } = await supabase.from("chat_conversation_members").insert([
    { conversation_id: created.id, user_id: userId },
    { conversation_id: created.id, user_id: peerId }
  ]);
  if (membersError) {
    await supabase.from("chat_conversations").delete().eq("id", created.id);
    throw membersError;
  }

  return created;
}

async function createGroupConversation(userId, { title, memberIds = [] } = {}) {
  const trimmedTitle = (title || "").trim();
  if (!trimmedTitle) throw new Error("Group title is required");

  const uniqueMemberIds = [...new Set((memberIds || []).filter((id) => id && id !== userId))];
  if (uniqueMemberIds.length === 0) throw new Error("At least one other member is required");

  const { data: conversation, error: insertError } = await supabase
    .from("chat_conversations")
    .insert({ is_group: true, title: trimmedTitle, created_by: userId })
    .select()
    .single();
  if (insertError) throw insertError;

  const rows = [
    { conversation_id: conversation.id, user_id: userId, role: "admin" },
    ...uniqueMemberIds.map((id) => ({ conversation_id: conversation.id, user_id: id, role: "member" }))
  ];
  const { error: membersError } = await supabase.from("chat_conversation_members").insert(rows);
  if (membersError) {
    await supabase.from("chat_conversations").delete().eq("id", conversation.id);
    throw membersError;
  }

  return conversation;
}

// Any current member may add someone else - matches the product decision
// that group invites are open, only removal is admin-gated.
async function addMember(conversationId, targetUserId, actorId) {
  await requireMembership(conversationId, actorId);
  if (!targetUserId) throw new Error("User is required");

  const { error } = await supabase
    .from("chat_conversation_members")
    .upsert(
      { conversation_id: conversationId, user_id: targetUserId, role: "member" },
      { onConflict: "conversation_id,user_id", ignoreDuplicates: true }
    );
  if (error) throw error;
}

async function removeMember(conversationId, targetUserId, actorId) {
  const actorRole = await requireMembership(conversationId, actorId);
  if (actorRole !== "admin") throw new Error("Only an admin can remove a member");

  const { error } = await supabase
    .from("chat_conversation_members")
    .delete()
    .eq("conversation_id", conversationId)
    .eq("user_id", targetUserId);
  if (error) throw error;
}

// Self-removal, no role check - anyone can always leave their own conversation.
async function leaveConversation(conversationId, userId) {
  const { error } = await supabase
    .from("chat_conversation_members")
    .delete()
    .eq("conversation_id", conversationId)
    .eq("user_id", userId);
  if (error) throw error;
}

async function getConversationMembers(conversationId, viewerId) {
  await requireMembership(conversationId, viewerId);
  const { data, error } = await supabase
    .from("chat_conversation_members")
    .select("user_id, role, joined_at, employee_users(employee_name, designation)")
    .eq("conversation_id", conversationId);
  if (error) throw error;

  return (data || []).map((row) => ({
    userId: row.user_id,
    role: row.role,
    joinedAt: row.joined_at,
    employeeName: row.employee_users ? row.employee_users.employee_name : null,
    designation: row.employee_users ? row.employee_users.designation : null
  }));
}

// Replaces chatCore.getConversations()'s 500-row-scan-and-fold: this is
// bounded by how many conversations the user is in, not by how many messages
// exist across all of them, so one busy group can no longer evict quieter
// conversations from the list.
async function getConversationsForUser(userId) {
  const { data: memberships, error: membershipError } = await supabase
    .from("chat_conversation_members")
    .select("conversation_id, hidden_at, last_read_at")
    .eq("user_id", userId);
  if (membershipError) throw membershipError;
  if (!memberships || memberships.length === 0) return [];

  const membershipByConvo = new Map(memberships.map((m) => [m.conversation_id, m]));
  const conversationIds = [...membershipByConvo.keys()];

  const [{ data: conversations, error: convoError }, { data: allMembers, error: membersError }, unread] =
    await Promise.all([
      supabase
        .from("chat_conversations")
        .select("*")
        .in("id", conversationIds)
        .order("last_message_at", { ascending: false, nullsFirst: false }),
      supabase.from("chat_conversation_members").select("conversation_id, user_id").in("conversation_id", conversationIds),
      getUnreadCounts(userId)
    ]);
  if (convoError) throw convoError;
  if (membersError) throw membersError;

  const memberIdsByConvo = new Map();
  for (const row of allMembers || []) {
    if (!memberIdsByConvo.has(row.conversation_id)) memberIdsByConvo.set(row.conversation_id, []);
    memberIdsByConvo.get(row.conversation_id).push(row.user_id);
  }

  return (conversations || [])
    .filter((convo) => isConversationVisible(convo, membershipByConvo.get(convo.id)))
    .map((convo) => {
      const memberIds = memberIdsByConvo.get(convo.id) || [];
      return {
        id: convo.id,
        isGroup: convo.is_group,
        title: convo.title,
        avatarUrl: convo.avatar_url,
        memberIds,
        // For a 1:1 conversation the frontend still wants "the other person" -
        // derive it here so callers don't need to know the membership shape.
        peerId: convo.is_group ? null : memberIds.find((id) => id !== userId) || null,
        lastMessage: convo.last_message_body,
        lastMessageAt: convo.last_message_at,
        lastMessageSenderId: convo.last_message_sender_id,
        unread: unread.byConversation[convo.id] || 0
      };
    });
}

// Resolve at read time rather than storing a URL. Signed links expire quickly,
// so moving the bucket or project later only means changing ATTACHMENT_BUCKET,
// not rewriting every stored row.
async function attachmentSignedUrl(path) {
  if (!path) return null;
  const { data, error } = await supabase.storage
    .from(ATTACHMENT_BUCKET)
    .createSignedUrl(path, 300);
  if (error) throw error;
  return data?.signedUrl || null;
}

async function sendMessage(senderId, conversationId, body) {
  if (typeof body !== "string" || !body.trim()) throw new Error("Message body is required");
  if (body.length > 4000) throw new Error("Message body must be 4000 characters or fewer");
  if (!conversationId) throw new Error("Conversation is required");
  const rpc = await supabase.rpc("send_chat_message", {
    p_sender_id: senderId,
    p_conversation_id: conversationId,
    p_body: body.trim()
  });
  if (!rpc.error) return rpc.data;
  if (!/function|schema cache|could not find/i.test(String(rpc.error.message || ""))) throw rpc.error;

  // Compatibility fallback until the manually applied RPC is deployed.
  await requireMembership(conversationId, senderId);
  const trimmed = body.trim();
  const { data: message, error: insertError } = await supabase
    .from("chat_messages")
    .insert({ sender_id: senderId, recipient_id: null, conversation_id: conversationId, kind: "message", body: trimmed })
    .select()
    .single();
  if (insertError) throw insertError;
  const { error: updateError } = await supabase
    .from("chat_conversations")
    .update({ last_message_at: message.created_at, last_message_body: trimmed, last_message_sender_id: senderId })
    .eq("id", conversationId);
  if (updateError) throw updateError;
  return message;
}

// Attachment-only messages are allowed (empty caption) - body stays "" rather
// than null so it keeps satisfying chat_messages' existing `not null` check.
async function sendAttachmentMessage(senderId, conversationId, { caption, path, name, type, size } = {}) {
  if (!conversationId) throw new Error("Conversation is required");
  if (!path) throw new Error("Attachment is required");
  await requireMembership(conversationId, senderId);

  if (caption != null && typeof caption !== "string") throw new Error("Caption must be text");
  if (typeof caption === "string" && caption.length > 4000) throw new Error("Caption must be 4000 characters or fewer");
  const trimmedCaption = (caption || "").trim();
  const { data: message, error: insertError } = await supabase
    .from("chat_messages")
    .insert({
      sender_id: senderId,
      recipient_id: null,
      conversation_id: conversationId,
      kind: "message",
      body: trimmedCaption,
      attachment_path: path,
      attachment_name: name || null,
      attachment_type: type || null,
      attachment_size: size || null
    })
    .select()
    .single();
  if (insertError) throw insertError;

  const preview = trimmedCaption || `📎 ${name || "Attachment"}`;
  const { error: updateError } = await supabase
    .from("chat_conversations")
    .update({
      last_message_at: message.created_at,
      last_message_body: preview,
      last_message_sender_id: senderId
    })
    .eq("id", conversationId);
  if (updateError) throw updateError;

  return message;
}

async function getThreadMessages(conversationId, { viewerId, limit = 50, before = null } = {}) {
  await requireMembership(conversationId, viewerId);
  let query = supabase
    .from("chat_messages")
    .select("*")
    .eq("conversation_id", conversationId)
    .order("created_at", { ascending: false })
    .limit(limit);

  if (before) query = query.lt("created_at", before);

  const { data, error } = await query;
  if (error) throw error;

  const rows = await Promise.all((data || []).map(async (row) =>
    row.attachment_path ? { ...row, attachment_url: await attachmentSignedUrl(row.attachment_path) } : row
  ));
  return rows.reverse();
}

async function markConversationRead(conversationId, userId) {
  await requireMembership(conversationId, userId);
  const { error } = await supabase
    .from("chat_conversation_members")
    .update({ last_read_at: new Date().toISOString() })
    .eq("conversation_id", conversationId)
    .eq("user_id", userId);
  if (error) throw error;
}

// Per-member watermark unread count, not per-message receipts - a message
// counts as unread for a member until their last_read_at passes its
// created_at. One count query per membership; fine at this table's size, and
// keeps this file free of a Postgres function the way the rest of the
// migration stays additive-SQL-only.
async function getUnreadCounts(userId) {
  const rpc = await supabase.rpc("get_chat_unread_counts", { p_user_id: userId });
  if (!rpc.error) return rpc.data || { totalUnread: 0, byConversation: {} };
  if (!/function|schema cache|could not find/i.test(String(rpc.error.message || ""))) throw rpc.error;

  const { data: memberships, error: membershipError } = await supabase
    .from("chat_conversation_members")
    .select("conversation_id, last_read_at")
    .eq("user_id", userId);
  if (membershipError) throw membershipError;
  if (!memberships || memberships.length === 0) return { totalUnread: 0, byConversation: {} };

  const byConversation = {};
  let totalUnread = 0;

  await Promise.all(
    memberships.map(async (membership) => {
      let query = supabase
        .from("chat_messages")
        .select("id", { count: "exact", head: true })
        .eq("conversation_id", membership.conversation_id)
        .neq("sender_id", userId);
      if (membership.last_read_at) query = query.gt("created_at", membership.last_read_at);

      const { count, error } = await query;
      if (error) throw error;
      if (count) {
        byConversation[membership.conversation_id] = count;
        totalUnread += count;
      }
    })
  );

  return { totalUnread, byConversation };
}

async function hideConversation(conversationId, userId) {
  await requireMembership(conversationId, userId);
  const { error } = await supabase
    .from("chat_conversation_members")
    .update({ hidden_at: new Date().toISOString() })
    .eq("conversation_id", conversationId)
    .eq("user_id", userId);
  if (error) throw error;
}

module.exports = {
  dmKey,
  isConversationVisible,
  requireMembership,
  requireDirectConversation,
  createDirectConversation,
  createGroupConversation,
  addMember,
  removeMember,
  leaveConversation,
  getConversationMembers,
  getConversationsForUser,
  sendMessage,
  sendAttachmentMessage,
  attachmentSignedUrl,
  ATTACHMENT_BUCKET,
  ATTACHMENT_KEY_PREFIX,
  CHAT_ATTACHMENT_TYPES,
  chatAttachmentType,
  getThreadMessages,
  markConversationRead,
  getUnreadCounts,
  hideConversation
};
