const { Server } = require("socket.io");
const cookie = require("cookie");
const jwt = require("jsonwebtoken");
const {
  AUTH_COOKIE_NAME,
  getJwtSecret,
  loadEmployeeById,
  safeUser
} = require("./authCore");
const {
  sendMessage,
  assignTask,
  completeTask,
  markThreadRead,
  getThreadMessages,
  getUnreadCounts,
  getTasks,
  getDirectory
} = require("./chatCore");

const onlineUsers = new Map();

// The REST chat routes need to broadcast too, but they run outside initSocket's
// closure. Holding the instance here lets emitToUser() reach it.
let ioRef = null;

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

    if (!onlineUsers.has(userId)) {
      onlineUsers.set(userId, new Set());
    }
    onlineUsers.get(userId).add(socket.id);

    io.emit("presence:update", { userId, online: true });

    socket.on("message:send", async (payload, callback) => {
      try {
        const { recipientId, body } = payload;
        const msg = await sendMessage(userId, recipientId, body);

        io.to(`user:${recipientId}`).emit("message:new", msg);
        io.to(userRoom).emit("message:new", msg);

        if (callback) callback({ success: true, data: msg });
      } catch (err) {
        if (callback) callback({ success: false, error: err.message });
      }
    });

    socket.on("task:assign", async (payload, callback) => {
      try {
        const { recipientId, body } = payload;
        const task = await assignTask(userId, recipientId, body);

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
        const { taskId } = payload;
        // The task is archived and deleted by this call; `updated` is the archive
        // record, which carries sender_id/recipient_id purely for routing.
        const updated = await completeTask(taskId, userId);

        const senderRoom = `user:${updated.sender_id}`;
        const recipientRoom = `user:${updated.recipient_id}`;

        io.to(senderRoom).emit("task:updated", updated);
        io.to(recipientRoom).emit("task:updated", updated);

        if (callback) callback({ success: true, data: updated });
      } catch (err) {
        if (callback) callback({ success: false, error: err.message });
      }
    });

    socket.on("thread:read", async (payload) => {
      try {
        const { peerId } = payload;
        await markThreadRead(userId, peerId);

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

module.exports = { initSocket, emitToUser };
