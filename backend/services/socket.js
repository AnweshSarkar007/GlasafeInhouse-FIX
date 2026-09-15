const { Server } = require("socket.io");
const cookie = require("cookie");
const jwt = require("jsonwebtoken");
const {
  AUTH_COOKIE_NAME,
  getJwtSecret,
  loadEmployeeById,
  safeUser
} = require("./authCore");
const { assignTask, completeTask, acknowledgeTask } = require("./chatCore");
const {
  sendMessage: sendConversationMessage,
  markConversationRead,
  getUnreadCounts,
  requireDirectConversation
} = require("./chatConversations");
const { supabase } = require("./authCore");

const onlineUsers = new Map();

// The REST chat routes need to broadcast too, but they run outside initSocket's
// closure. Holding the instance here lets emitToUser()/emitToConversation() reach it.
let ioRef = null;

function conversationRoom(conversationId) {
  return `conversation:${conversationId}`;
}

function isUserOnline(userId) {
  return onlineUsers.has(userId) && onlineUsers.get(userId).size > 0;
}

async function joinUserToTheirConversations(socket, userId) {
  const { data, error } = await supabase
    .from("chat_conversation_members")
    .select("conversation_id")
    .eq("user_id", userId);
  if (error) throw error;

  for (const row of data || []) {
    socket.join(conversationRoom(row.conversation_id));
  }
}

function initSocket(httpServer) {
  const io = new Server(httpServer, {
    cors: {
      origin: (origin, callback) => {
        if (!process.env.FRONTEND_URL) {
          return callback(null, origin || "*");
        }
        const allowedOrigins = [
          "http://localhost:3000",
          "http://localhost:5000",
          "https://glasafe-ops-2.onrender.com",
          process.env.FRONTEND_URL
        ];
        if (allowedOrigins.includes(origin)) {
          callback(null, true);
        } else {
          callback(new Error("CORS blocked"));
        }
      },
      credentials: true
    }
  });

  io.use(async (socket, next) => {
    try {
      const cookies = cookie.parse(socket.handshake.headers.cookie || "");
      const token = cookies[AUTH_COOKIE_NAME];

      if (!token) {
        return next(new Error("No authentication token"));
      }

      const decoded = jwt.verify(token, getJwtSecret());
      const employee = await loadEmployeeById(decoded.id);

      if (!employee) {
        return next(new Error("User not found or inactive"));
      }

      socket.data.user = safeUser(employee);
      socket.data.employeeRow = employee;
      next();
    } catch (err) {
      next(new Error(`Authentication failed: ${err.message}`));
    }
  });

  io.on("connection", (socket) => {
    const userId = socket.data.user.id;
    const userRoom = `user:${userId}`;

    socket.join(userRoom);
    joinUserToTheirConversations(socket, userId).catch((err) => {
      console.error("[chat] conversation room join failed", { userId, message: err.message });
      // A transient Supabase failure must not leave a connected client
      // permanently deaf to group/direct broadcasts.
      setTimeout(() => {
        if (socket.connected) joinUserToTheirConversations(socket, userId).catch(() => {});
      }, 2000);
    });

    if (!onlineUsers.has(userId)) {
      onlineUsers.set(userId, new Set());
    }
    onlineUsers.get(userId).add(socket.id);

    io.emit("presence:update", { userId, online: true });

    // Legacy 1:1-by-recipient send, kept for the REST/legacy task path.
    // Group and conversation-aware sends go through message:send below.
    socket.on("message:send", async (payload, callback) => {
      try {
        const { conversationId, body } = payload;
        const msg = await sendConversationMessage(userId, conversationId, body);

        io.to(conversationRoom(conversationId)).emit("message:new", msg);

        if (callback) callback({ success: true, data: msg });
      } catch (err) {
        if (callback) callback({ success: false, error: err.message });
      }
    });

    socket.on("task:assign", async (payload, callback) => {
      try {
        const { recipientId, body, conversationId, linkedOrderId } = payload;
        if (conversationId) {
          await requireDirectConversation(conversationId, userId, recipientId);
        }
        const task = await assignTask(userId, recipientId, body, conversationId || null, null, linkedOrderId || null);

        // A personal task has the same sender and recipient - emitting to both
        // rooms would deliver it to the same socket twice.
        io.to(`user:${recipientId}`).emit("task:new", task);
        if (recipientId !== userId) {
          io.to(userRoom).emit("task:new", task);
        }

        if (callback) callback({ success: true, data: task });
      } catch (err) {
        if (callback) callback({ success: false, error: err.message });
      }
    });

    socket.on("task:complete", async (payload, callback) => {
      try {
        const { taskId, completionNote } = payload;
        // Delegated tasks stay live as done until the assigner acknowledges them;
        // personal tasks are archived immediately. Both payloads carry routing IDs.
        const updated = await completeTask(taskId, userId, completionNote);

        const senderRoom = `user:${updated.sender_id}`;
        const recipientRoom = `user:${updated.recipient_id}`;

        io.to(senderRoom).emit("task:updated", updated);
        if (updated.recipient_id !== updated.sender_id) io.to(recipientRoom).emit("task:updated", updated);

        if (callback) callback({ success: true, data: updated });
      } catch (err) {
        if (callback) callback({ success: false, error: err.message });
      }
    });

    socket.on("task:acknowledge", async (payload, callback) => {
      try {
        const updated = await acknowledgeTask(payload.taskId, userId);
        io.to(`user:${updated.sender_id}`).emit("task:updated", updated);
        if (updated.recipient_id !== updated.sender_id) {
          io.to(`user:${updated.recipient_id}`).emit("task:updated", updated);
        }
        if (callback) callback({ success: true, data: updated });
      } catch (err) {
        if (callback) callback({ success: false, error: err.message });
      }
    });

    socket.on("thread:read", async (payload) => {
      try {
        const { conversationId } = payload;
        await markConversationRead(conversationId, userId);

        const unreadCounts = await getUnreadCounts(userId);
        io.to(userRoom).emit("unread:sync", unreadCounts);
      } catch (err) {
      }
    });

    socket.on("disconnect", () => {
      const sockets = onlineUsers.get(userId);
      if (sockets) {
        sockets.delete(socket.id);
        if (sockets.size === 0) {
          onlineUsers.delete(userId);
          io.emit("presence:update", { userId, online: false });
        }
      }
    });
  });

  ioRef = io;
  return io;
}

// The REST fallbacks in chat.js (used whenever the socket is down) write to the
// database but used to emit nothing, so the recipient was never told a message
// had arrived. Routes call this to mirror the socket handlers' broadcasts.
// No-ops before initSocket runs, and on hosts with no long-running server.
function emitToUser(userId, event, payload) {
  if (!ioRef || !userId) return;
  ioRef.to(`user:${userId}`).emit(event, payload);
}

// Same mirroring purpose as emitToUser(), for the conversation-room broadcast
// shape the socket message:send handler above uses.
function emitToConversation(conversationId, event, payload) {
  if (!ioRef || !conversationId) return;
  ioRef.to(conversationRoom(conversationId)).emit(event, payload);
}

// A member added to a group mid-session needs their already-connected sockets
// pulled into the room immediately, or they get nothing until they reload -
// socket.io v4's adapter-level socketsJoin/socketsLeave do this without the
// member's own socket having to ask. io.in(`user:${userId}`) targets every
// socket that user currently has open (multi-tab), same as emitToUser's room.
//
// Both calls are synchronous with the default in-memory adapter (this app is
// one Render service, no Redis/cluster adapter) - only a clustered adapter
// makes them return a Promise worth awaiting. If this ever moves behind a
// cluster adapter, the route handlers that call these need to await them
// before responding, or a message sent immediately after can race the join.
function joinConversationRoom(conversationId, userId) {
  if (!ioRef) return;
  ioRef.in(`user:${userId}`).socketsJoin(conversationRoom(conversationId));
}

function leaveConversationRoom(conversationId, userId) {
  if (!ioRef) return;
  ioRef.in(`user:${userId}`).socketsLeave(conversationRoom(conversationId));
}

module.exports = { initSocket, emitToUser, emitToConversation, joinConversationRoom, leaveConversationRoom, isUserOnline };
