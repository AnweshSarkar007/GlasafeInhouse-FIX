((window) => {
  let socket = null;
  let currentUser = null;
  let currentThread = null;
  let directory = [];
  let conversations = [];
  let unreadCounts = { totalUnread: 0, byPeer: {} };
  let tasks = [];
  let hasConnectedOnce = false;
  // Notification icons are per-sender, so they are worth building once.
  const avatarIconCache = new Map();

  const NOTIFIED_KEY = "glasafe-chat-notified";
  const NOTIFY_SNOOZE_KEY = "glasafe-chat-notify-snoozed";

  function formatChatTime(isoString) {
    const date = new Date(isoString);
    const now = new Date();
    const diffMs = now - date;
    const diffMins = Math.floor(diffMs / 60000);
    const diffHours = Math.floor(diffMs / 3600000);
    const diffDays = Math.floor(diffMs / 86400000);

    if (diffMins < 1) return "now";
    if (diffMins < 60) return `${diffMins}m ago`;
    if (diffHours < 24) return date.toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit" });
    if (diffDays < 7) return date.toLocaleDateString("en-IN", { weekday: "short", month: "short", day: "numeric" });
    return date.toLocaleDateString("en-IN", { month: "short", day: "numeric", year: "2-digit" });
  }

  function escapeHtml(text) {
    const map = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#039;" };
    return String(text || "").replace(/[&<>"']/g, (c) => map[c]);
  }

  function peerName(userId) {
    if (currentUser && userId === currentUser.id) return "you";
    const emp = directory.find((e) => e.id === userId);
    return emp ? emp.employee_name : "Unknown";
  }

  // Up to two initials for the avatar circle, e.g. "Anshul Choukany" -> "AC".
  function initials(name) {
    const parts = String(name || "").trim().split(/\s+/).filter(Boolean);
    if (!parts.length) return "?";
    const first = parts[0][0] || "";
    const second = parts.length > 1 ? parts[parts.length - 1][0] : "";
    return (first + second).toUpperCase();
  }

  function wireTaskCheckboxes(container) {
    container.querySelectorAll(".chat-task-check input[type=checkbox]:not(:disabled)").forEach((box) => {
      box.addEventListener("change", () => {
        if (!box.checked) return;
        box.disabled = true;
        markTaskDone(box.dataset.taskId);
      });
    });
  }

  async function init() {
    try {
      currentUser = await window.PremiumUX.fetchCurrentUser();
      if (!currentUser) return;

      injectChatWidget();
      await loadDirectory();
      await loadConversations();
      await loadUnreadCounts();
      // Populates the Tasks tab badge before the tab is ever opened.
      await renderTasksList();

      connectSocket();
    } catch (err) {
      console.error("[chat] init error:", err);
    }
  }

  function injectChatWidget() {
    const navAccount = document.querySelector(".app-nav__account");
    if (!navAccount) return;

    const html = `
<div class="chat-widget">
  <button type="button" class="chat-notify-pill" id="chatNotifyPill" hidden title="Get a desktop notification when someone messages you">
    <span aria-hidden="true">&#128276;</span> Enable notifications
  </button>
  <button type="button" class="btn ghost chat-toggle" id="chatToggle" aria-expanded="false" aria-label="Chat">
    Chat <span class="chat-badge" id="chatBadge" hidden>0</span>
  </button>
  <div class="chat-panel" id="chatPanel" hidden>
    <div class="chat-panel__tabs">
      <div class="chat-header-peer" id="chatHeaderPeer" hidden>
        <button type="button" class="chat-header-back" id="chatThreadBack" aria-label="Back" title="Back">&#8592;</button>
        <span class="chat-avatar chat-avatar-sm" id="chatHeaderAvatar"></span>
        <span class="chat-header-name" id="chatThreadName"></span>
      </div>
      <button type="button" class="chat-tab active" data-tab="chat">Chat</button>
      <button type="button" class="chat-tab" data-tab="tasks">Tasks <span class="chat-tab-badge" id="tasksBadge" hidden>0</span></button>
      <button type="button" class="chat-tab-add" id="chatTaskAdd" aria-label="New task" title="New task">+</button>
    </div>
    <div class="chat-notify-hint" id="chatNotifyHint" hidden>
      Desktop notifications are blocked for this site. Chrome will not re-ask &mdash; turn them back on under
      Site settings &rsaquo; Notifications (the tune icon at the left of the address bar).
    </div>
    <div class="chat-panel__body" data-view="chat" style="display: none;">
      <div class="chat-list-head" id="chatListHead">
        <span>Messages</span>
        <button type="button" class="chat-compose-btn" id="chatComposeBtn" aria-label="New message" title="New message">
          <svg width="20" height="20" viewBox="0 0 24 24" fill="none" aria-hidden="true">
            <path d="M3 7.5A1.5 1.5 0 0 1 4.5 6h9M19.5 11v8.5a1.5 1.5 0 0 1-1.5 1.5H4.5A1.5 1.5 0 0 1 3 19.5v-12" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"/>
            <path d="m3.5 6.7 7.2 6.3c.7.6 1.7.6 2.4 0l3.6-3.1" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"/>
            <circle cx="18.8" cy="5.2" r="4.4" fill="#f43f5e"/>
            <path d="M18.8 3.2v4M16.8 5.2h4" stroke="#fff" stroke-width="1.6" stroke-linecap="round"/>
          </svg>
        </button>
      </div>
      <div class="chat-conversations" id="chatConversations"></div>
      <div class="chat-picker" id="chatPicker" hidden>
        <button type="button" class="chat-thread-back" id="chatPickerBack">← Back</button>
        <input type="text" class="chat-input-field" id="chatPickerSearch" placeholder="Search people...">
        <div class="chat-directory" id="chatDirectory"></div>
      </div>
      <div class="chat-thread" id="chatThread" hidden>
        <div class="chat-thread-messages" id="chatThreadMessages"></div>
        <div class="chat-thread-input">
          <textarea class="chat-input-field" id="chatMessageInput" placeholder="Type a message or task..." rows="1"></textarea>
          <div class="chat-thread-actions">
            <button type="button" class="chat-send-btn chat-btn-outline" id="chatAssignBtn">Assign Task</button>
            <button type="button" class="chat-send-btn chat-btn-primary" id="chatSendBtn">Send</button>
          </div>
        </div>
      </div>
    </div>
    <div class="chat-panel__body" data-view="tasks" style="display: none;">
      <div class="chat-task-new" id="chatTaskNew" hidden>
        <input type="text" class="chat-input-field" id="chatTaskInput" placeholder="New task...">
        <button class="chat-send-btn" id="chatTaskSave">Save</button>
      </div>
      <div class="chat-tasks-list" id="chatTasksList"></div>
    </div>
  </div>
</div>
    `;
    navAccount.insertAdjacentHTML("afterbegin", html);
    wireEventListeners();
  }

  function wireEventListeners() {
    const toggle = document.getElementById("chatToggle");
    const panel = document.getElementById("chatPanel");
    const widget = document.querySelector(".chat-widget");
    const tabs = document.querySelectorAll(".chat-tab");
    const threadBack = document.getElementById("chatThreadBack");
    const composeBtn = document.getElementById("chatComposeBtn");
    const pickerBack = document.getElementById("chatPickerBack");
    const pickerSearch = document.getElementById("chatPickerSearch");
    const sendBtn = document.getElementById("chatSendBtn");
    const assignBtn = document.getElementById("chatAssignBtn");
    const msgInput = document.getElementById("chatMessageInput");
    const taskAdd = document.getElementById("chatTaskAdd");
    const taskNew = document.getElementById("chatTaskNew");
    const taskInput = document.getElementById("chatTaskInput");
    const taskSave = document.getElementById("chatTaskSave");

    toggle.addEventListener("click", (e) => {
      e.stopPropagation();
      const isOpen = widget.classList.contains("open");
      if (isOpen) {
        closeChatPanel();
      } else {
        openChatPanel();
      }
    });

    document.addEventListener("click", (e) => {
      if (widget.classList.contains("open") && !widget.contains(e.target)) {
        closeChatPanel();
      }
    });

    document.addEventListener("keydown", (e) => {
      if (e.key === "Escape" && widget.classList.contains("open")) {
        closeChatPanel();
      }
    });

    tabs.forEach((tab) => {
      tab.addEventListener("click", () => switchToView(tab.dataset.tab));
    });

    taskAdd.addEventListener("click", () => {
      switchToView("tasks");
      taskNew.hidden = false;
      taskInput.value = "";
      taskInput.focus();
    });

    taskSave.addEventListener("click", savePersonalTask);
    taskInput.addEventListener("keydown", (e) => {
      if (e.key === "Enter") {
        e.preventDefault();
        savePersonalTask();
      } else if (e.key === "Escape") {
        hideNewTaskRow();
      }
    });

    threadBack.addEventListener("click", () => {
      currentThread = null;
      showChatSubview("list");
      loadConversations();
    });

    composeBtn.addEventListener("click", () => {
      switchToView("chat");
      showChatSubview("picker");
      pickerSearch.value = "";
      renderDirectory();
      pickerSearch.focus();
    });

    pickerBack.addEventListener("click", () => showChatSubview("list"));
    pickerSearch.addEventListener("input", () => renderDirectory(pickerSearch.value));

    const notifyPill = document.getElementById("chatNotifyPill");
    notifyPill.addEventListener("click", (e) => {
      // The document-level handler below closes the panel on any outside click.
      e.stopPropagation();
      handleNotifyPillClick();
    });
    refreshNotifyAffordances();

    sendBtn.addEventListener("click", sendMessage);
    assignBtn.addEventListener("click", assignFromThread);
    msgInput.addEventListener("keydown", (e) => {
      if (e.key === "Enter" && !e.shiftKey) {
        e.preventDefault();
        sendMessage();
      }
    });
  }

  // Both live at module scope rather than inside wireEventListeners: clicking an
  // OS notification has to be able to open the panel too.
  function closeChatPanel() {
    const widget = document.querySelector(".chat-widget");
    const toggle = document.getElementById("chatToggle");
    const panel = document.getElementById("chatPanel");
    if (!widget) return;
    widget.classList.remove("open");
    toggle.setAttribute("aria-expanded", "false");
    panel.hidden = true;
    hideNewTaskRow();
  }

  function openChatPanel() {
    const widget = document.querySelector(".chat-widget");
    const toggle = document.getElementById("chatToggle");
    const panel = document.getElementById("chatPanel");
    if (!widget) return;
    widget.classList.add("open");
    toggle.setAttribute("aria-expanded", "true");
    panel.hidden = false;
    if (!currentThread) showChatSubview("list");
    loadConversations();
    // No tab is active on first open, which would show an empty panel.
    if (!document.querySelector(".chat-panel__body.active")) switchToView("chat");
    // Opening the panel is the user gesture browsers require before a
    // permission prompt; notifications are always on once granted.
    requestNotificationPermission();
  }

  // The new-task row is only ever opened by the (+) button, so any other way of
  // arriving at a view closes it again.
  function hideNewTaskRow() {
    const row = document.getElementById("chatTaskNew");
    const input = document.getElementById("chatTaskInput");
    if (row) row.hidden = true;
    if (input) input.value = "";
  }

  // The Chat tab has three mutually exclusive sub-views; keeping the toggling in
  // one place stops the panes from fighting each other.
  function showChatSubview(view) {
    const panes = {
      list: ["chatListHead", "chatConversations"],
      picker: ["chatPicker"],
      thread: ["chatThread", "chatHeaderPeer"]
    };
    Object.keys(panes).forEach((name) => {
      panes[name].forEach((id) => {
        const el = document.getElementById(id);
        if (el) el.hidden = name !== view;
      });
    });
  }

  function switchToView(view) {
    hideNewTaskRow();
    document.querySelectorAll(".chat-tab").forEach((t) => {
      t.classList.toggle("active", t.dataset.tab === view);
    });
    document.querySelectorAll(".chat-panel__body").forEach((b) => {
      const isActive = b.dataset.view === view;
      b.style.display = isActive ? "flex" : "none";
      b.classList.toggle("active", isActive);
    });
    if (view === "tasks") renderTasksList();
  }

  // ---- Notifications ------------------------------------------------------

  // document.hidden stays false for a window that is merely unfocused - the
  // portal-on-a-second-monitor and other-app-on-top cases. Those are exactly
  // when a desktop notification is wanted, so focus is the real test.
  function windowIsFocused() {
    return !document.hidden && document.hasFocus();
  }

  // Every open portal tab holds its own socket in the same user room, so all of
  // them receive message:new and all of them would notify. A shared `tag`
  // collapses the toasts into one, but `renotify` re-alerts on each call, so the
  // user still hears one ding per tab. Claiming the message id is what actually
  // suppresses the duplicates.
  //
  // localStorage rather than BroadcastChannel: the read and the write have to
  // happen with nothing async between them, and channel delivery is async - both
  // tabs would clear the check before either broadcast landed.
  function claimNotification(id) {
    if (!id) return true;
    try {
      const seen = JSON.parse(window.localStorage.getItem(NOTIFIED_KEY) || "[]");
      if (seen.indexOf(id) !== -1) return false;
      seen.push(id);
      // Only recent ids can still be racing; anything older is long settled.
      window.localStorage.setItem(NOTIFIED_KEY, JSON.stringify(seen.slice(-50)));
      return true;
    } catch (err) {
      // Storage disabled or full - notify rather than go silent.
      return true;
    }
  }

  // Constructing the notification can still fail after the claim is taken (an
  // unsupported option, a platform refusal). Hand the id back so another tab is
  // not locked out of retrying it.
  function releaseNotification(id) {
    if (!id) return;
    try {
      const seen = JSON.parse(window.localStorage.getItem(NOTIFIED_KEY) || "[]");
      const next = seen.filter((seenId) => seenId !== id);
      window.localStorage.setItem(NOTIFIED_KEY, JSON.stringify(next));
    } catch (err) {
      // Nothing to release if storage is unavailable.
    }
  }

  // Windows renders the notification icon at roughly 48px, which turns the
  // wordmark logo into mush. A per-sender initials disc is legible at that size
  // and is what makes the toast read as a message from a person.
  function avatarIcon(name) {
    if (avatarIconCache.has(name)) return avatarIconCache.get(name);
    let url = "";
    try {
      const size = 96;
      const canvas = document.createElement("canvas");
      canvas.width = size;
      canvas.height = size;
      const ctx = canvas.getContext("2d");
      ctx.fillStyle = "#0f172a";
      ctx.beginPath();
      ctx.arc(size / 2, size / 2, size / 2, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = "#ffffff";
      ctx.font = '700 38px system-ui, -apple-system, "Segoe UI", sans-serif';
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(initials(name), size / 2, size / 2 + 2);
      url = canvas.toDataURL("image/png");
    } catch (err) {
      url = "";
    }
    avatarIconCache.set(name, url);
    return url;
  }

  function truncate(text, max) {
    const value = String(text || "");
    return value.length > max ? value.slice(0, max - 1) + "…" : value;
  }

  function requestNotificationPermission() {
    if (typeof Notification === "undefined") return;
    if (Notification.permission !== "default") return;
    Notification.requestPermission()
      .then(() => refreshNotifyAffordances())
      .catch(() => {});
  }

  // Focuses whichever tab raised the notification and drops the user straight
  // into that conversation.
  function openChatFromNotification(peerId) {
    try {
      window.focus();
    } catch (err) {
      // A blocked focus() is not worth failing the rest of the handler over.
    }
    openChatPanel();
    switchToView("chat");
    if (peerId) openThread(peerId, peerName(peerId));
  }

  // `body` is rendered by the OS, never as HTML - escaping it here would put a
  // literal "&amp;" in front of the user.
  function showOsNotification(opts) {
    if (typeof Notification === "undefined") return;
    if (Notification.permission !== "granted") return;
    if (!claimNotification(opts.id)) return;
    try {
      const note = new Notification(opts.title, {
        body: truncate(opts.body, 120),
        icon: avatarIcon(opts.iconName || opts.title),
        // Per-conversation stacking: a second message replaces the first rather
        // than piling up, and renotify re-alerts so it is not silently swapped.
        tag: opts.tag,
        renotify: true
      });
      note.onclick = () => {
        note.close();
        openChatFromNotification(opts.peerId);
      };
    } catch (err) {
      releaseNotification(opts.id);
      console.warn("[chat] notification failed:", err);
    }
  }

  // The in-page counterpart, for when the window IS focused. Shares PremiumUX's
  // toast stack so the two cannot overlap in the bottom-right corner.
  function showChatPopup(opts) {
    const stack = window.PremiumUX.ensureToastStack();
    const preview = opts.isTask ? "Task: " + opts.preview : opts.preview;
    const node = document.createElement("div");
    node.className = "chat-toast";
    node.setAttribute("role", "button");
    node.setAttribute("tabindex", "0");
    node.innerHTML = `
<span class="chat-avatar chat-toast__avatar">${escapeHtml(initials(opts.name))}</span>
<span class="chat-toast__text">
  <span class="chat-toast__name">${escapeHtml(opts.name)}</span>
  <span class="chat-toast__preview">${escapeHtml(truncate(preview, 90))}</span>
</span>
<button type="button" class="chat-toast__close" aria-label="Dismiss">&times;</button>
    `;

    let timer = null;
    const dismiss = () => {
      window.clearTimeout(timer);
      node.classList.add("fade-exit");
      window.setTimeout(() => node.remove(), window.PremiumUX.prefersReducedMotion ? 20 : 180);
    };

    node.querySelector(".chat-toast__close").addEventListener("click", (e) => {
      // Without this the card's own handler also fires and opens the thread.
      e.stopPropagation();
      dismiss();
    });
    node.addEventListener("click", () => {
      dismiss();
      openChatFromNotification(opts.peerId);
    });
    node.addEventListener("keydown", (e) => {
      if (e.key === "Enter" || e.key === " ") {
        e.preventDefault();
        node.click();
      }
    });

    stack.appendChild(node);
    timer = window.setTimeout(dismiss, 5000);
  }

  // One entry point so the focused/unfocused split is decided in a single place.
  function announce(opts) {
    if (!windowIsFocused()) {
      showOsNotification(opts);
      return;
    }
    // Focused and already reading that thread - the message is on screen.
    if (opts.suppressWhenThreadOpen && currentThread && currentThread.id === opts.peerId) return;
    showChatPopup(opts);
  }

  // Permission is otherwise only ever asked for by opening the chat panel, so a
  // user who never clicks Chat stays on "default" forever and silently gets
  // nothing. "denied" cannot be re-prompted from script, so that case only gets
  // an explanation.
  function refreshNotifyAffordances() {
    const pill = document.getElementById("chatNotifyPill");
    const hint = document.getElementById("chatNotifyHint");
    if (!pill || !hint) return;

    if (typeof Notification === "undefined") {
      pill.hidden = true;
      hint.hidden = true;
      return;
    }

    let snoozed = false;
    try {
      snoozed = window.localStorage.getItem(NOTIFY_SNOOZE_KEY) === "1";
    } catch (err) {
      snoozed = false;
    }

    pill.hidden = Notification.permission !== "default" || snoozed;
    hint.hidden = Notification.permission !== "denied";
  }

  function handleNotifyPillClick() {
    if (typeof Notification === "undefined") return;
    Notification.requestPermission()
      .then((result) => {
        // Dismissing the browser prompt leaves it on "default". Stop offering it
        // rather than showing the pill again on every page load.
        if (result === "default") {
          try {
            window.localStorage.setItem(NOTIFY_SNOOZE_KEY, "1");
          } catch (err) {
            // Nothing to do - the pill simply reappears next load.
          }
        }
        refreshNotifyAffordances();
      })
      .catch(() => {});
  }

  async function loadConversations() {
    try {
      const res = await window.PremiumUX.apiJson("/api/chat/conversations");
      conversations = res.data || [];
    } catch (err) {
      console.error("[chat] loadConversations error:", err);
      conversations = [];
    }
    renderConversations();
  }

  function renderConversations() {
    const el = document.getElementById("chatConversations");
    if (!el) return;

    if (!conversations.length) {
      el.innerHTML = '<div class="chat-empty-state">No conversations yet</div>';
      return;
    }

    el.innerHTML = conversations
      .map((convo) => {
        const preview = convo.lastKind === "task" ? `Task: ${convo.lastMessage}` : convo.lastMessage;
        return `
<div class="chat-conversation-item" data-peer-id="${convo.peerId}" data-peer-name="${escapeHtml(convo.employee_name)}">
  <div class="chat-directory-item-name">
    <span class="chat-avatar chat-avatar-sm">${initials(convo.employee_name)}</span>
    <span class="chat-presence-dot ${convo.online ? "online" : "offline"}"></span>
    ${escapeHtml(convo.employee_name)}
    ${convo.unread ? `<span class="chat-badge">${convo.unread}</span>` : ""}
    <span class="chat-conversation-actions">
      <button type="button" class="chat-conversation-remove" aria-label="Remove from list" title="Remove from list">×</button>
    </span>
  </div>
  <div class="chat-conversation-preview">${convo.lastFromMe ? "You: " : ""}${escapeHtml(preview)}</div>
  <div class="chat-message-time">${formatChatTime(convo.lastMessageAt)}</div>
</div>
        `;
      })
      .join("");

    el.querySelectorAll(".chat-conversation-item").forEach((item) => {
      item.addEventListener("click", () => openThread(item.dataset.peerId, item.dataset.peerName));

      item.querySelectorAll(".chat-conversation-remove").forEach((btn) => {
        btn.addEventListener("click", (e) => {
          // Without this the row's own handler also fires and opens the thread.
          e.stopPropagation();
          hideConversation(item.dataset.peerId, item);
        });
      });
    });
  }

  // Removes the person from this user's list only - no message is deleted, so
  // re-opening the thread from the compose picker still shows everything.
  async function hideConversation(peerId, item) {
    try {
      await window.PremiumUX.apiJson(`/api/chat/conversations/${peerId}`, { method: "DELETE" });
      conversations = conversations.filter((c) => c.peerId !== peerId);
      // animateRemoval resolves after the fade; it takes no callback.
      await window.PremiumUX.animateRemoval(item);
      renderConversations();
    } catch (err) {
      window.PremiumUX.toast("Could not remove from list", "error");
    }
  }

  async function loadDirectory() {
    try {
      const res = await window.PremiumUX.apiJson("/api/chat/directory");
      directory = res.data || [];
    } catch (err) {
      console.error("[chat] loadDirectory error:", err);
    }
  }

  async function loadUnreadCounts() {
    try {
      const res = await window.PremiumUX.apiJson("/api/chat/unread-count");
      unreadCounts = res;
      updateBadge();
    } catch (err) {
      console.error("[chat] loadUnreadCounts error:", err);
    }
  }

  function updateBadge() {
    const badge = document.getElementById("chatBadge");
    if (unreadCounts.totalUnread > 0) {
      badge.textContent = unreadCounts.totalUnread;
      badge.hidden = false;
    } else {
      badge.hidden = true;
    }
  }

  // Renders the "new message" picker - the only place the full roster appears.
  function renderDirectory(filter = "") {
    const el = document.getElementById("chatDirectory");
    if (!el) return;

    const query = filter.trim().toLowerCase();
    const rows = query
      ? directory.filter((emp) => `${emp.employee_name} ${emp.designation}`.toLowerCase().includes(query))
      : directory;

    if (!rows.length) {
      el.innerHTML = `<div class="chat-empty-state">${query ? "No people found" : "No users available"}</div>`;
      return;
    }
    el.innerHTML = rows
      .map(
        (emp) => `
<div class="chat-directory-item" data-user-id="${emp.id}">
  <div class="chat-directory-item-name">
    <span class="chat-avatar chat-avatar-sm">${initials(emp.employee_name)}</span>
    <span class="chat-presence-dot ${emp.online ? "online" : "offline"}"></span>
    ${escapeHtml(emp.employee_name)}
  </div>
  <div class="chat-directory-item-designation">${escapeHtml(emp.designation)}</div>
</div>
      `
      )
      .join("");

    el.querySelectorAll(".chat-directory-item").forEach((item) => {
      item.addEventListener("click", () => {
        const emp = directory.find((e) => e.id === item.dataset.userId);
        if (emp) openThread(emp.id, emp.employee_name);
      });
    });
  }

  // Takes ids, not an employee row: conversation rows and directory rows have
  // different shapes and only the id/name are needed.
  async function openThread(peerId, name) {
    currentThread = { id: peerId, name };
    showChatSubview("thread");
    document.getElementById("chatHeaderAvatar").textContent = initials(name);
    document.getElementById("chatThreadName").textContent = name;
    await loadThreadMessages();
    document.getElementById("chatMessageInput").focus();
    // Opening marks the thread read, which changes the unread counts.
    loadConversations();
  }

  async function loadThreadMessages() {
    try {
      const res = await window.PremiumUX.apiJson(`/api/chat/threads/${currentThread.id}`);
      const messages = res.data || [];
      const msgsEl = document.getElementById("chatThreadMessages");
      if (!messages.length) {
        msgsEl.innerHTML = '<div class="chat-empty-state">No messages yet</div>';
        return;
      }
      msgsEl.innerHTML = messages
        .map((msg) => renderMessage(msg))
        .join("");
      wireTaskCheckboxes(msgsEl);
      msgsEl.scrollTop = msgsEl.scrollHeight;

      if (socket && socket.connected) {
        socket.emit("thread:read", { peerId: currentThread.id });
      }
    } catch (err) {
      console.error("[chat] loadThreadMessages error:", err);
    }
  }

  function renderMessage(msg) {
    const isOwn = msg.sender_id === currentUser.id;
    const time = formatChatTime(msg.created_at);
    const body = escapeHtml(msg.body);

    if (msg.kind === "task") {
      const isDone = msg.task_status === "done";
      // Only the person the task was assigned to can tick it off.
      const canMarkDone = !isOwn && !isDone;
      const heading = isOwn
        ? `You assigned "${body}" to ${escapeHtml(peerName(msg.recipient_id))}`
        : `${escapeHtml(peerName(msg.sender_id))} assigned you "${body}"`;
      return `
<div class="chat-message task${isDone ? " done" : ""}">
  <label class="chat-task-check">
    <input type="checkbox" data-task-id="${msg.id}" ${isDone ? "checked" : ""} ${canMarkDone ? "" : "disabled"}>
    <span>${heading}</span>
  </label>
  <div class="chat-task-meta">
    <span class="chat-status-pill ${isDone ? "done" : "open"}">${isDone ? "Done" : "Open"}</span>
    <span class="chat-message-time">${time}</span>
  </div>
</div>
      `;
    }

    return `
<div class="chat-message ${isOwn ? "own" : "other"}">
  <div>${body}</div>
  <div class="chat-message-time">${time}</div>
</div>
    `;
  }

  async function createTask(recipientId, body) {
    const payload = { recipientId, body };
    if (socket && socket.connected) {
      await new Promise((resolve, reject) => {
        socket.emit("task:assign", payload, (res) => {
          if (res && res.success) resolve(res.data);
          else reject(new Error((res && res.error) || "Failed to assign task"));
        });
      });
    } else {
      await window.PremiumUX.apiJson("/api/chat/tasks", { method: "POST", body: JSON.stringify(payload) });
    }
  }

  // Send and Assign share one input, so disabling only the clicked button would
  // leave the other live with the text still in the box.
  function setComposerBusy(busy) {
    ["chatSendBtn", "chatAssignBtn"].forEach((id) => {
      const btn = document.getElementById(id);
      if (btn) btn.disabled = busy;
    });
  }

  async function sendMessage() {
    const input = document.getElementById("chatMessageInput");
    const body = input.value.trim();
    if (!body || !currentThread) return;

    setComposerBusy(true);
    try {
      const payload = { recipientId: currentThread.id, body };
      if (socket && socket.connected) {
        socket.emit("message:send", payload, (res) => {
          if (!res.success) {
            window.PremiumUX.toast("Failed to send message", "error");
          }
        });
      } else {
        await window.PremiumUX.apiJson("/api/chat/messages", { method: "POST", body: JSON.stringify(payload) });
      }
      input.value = "";
      await loadThreadMessages();
      loadConversations();
    } catch (err) {
      window.PremiumUX.toast("Error sending message", "error");
    } finally {
      setComposerBusy(false);
    }
  }

  async function assignFromThread() {
    const input = document.getElementById("chatMessageInput");
    const body = input.value.trim();
    if (!body || !currentThread) return;

    setComposerBusy(true);
    try {
      await createTask(currentThread.id, body);
      input.value = "";
      await loadThreadMessages();
      loadConversations();
    } catch (err) {
      window.PremiumUX.toast("Error assigning task", "error");
    } finally {
      setComposerBusy(false);
    }
  }

  async function savePersonalTask() {
    const input = document.getElementById("chatTaskInput");
    const body = input.value.trim();
    if (!body) return;

    // Close the row straight away - it must not linger for the round trip, or
    // stay open if the request is slow or fails.
    hideNewTaskRow();

    const btn = document.getElementById("chatTaskSave");
    btn.disabled = true;
    try {
      // A personal task is assigned to yourself.
      await createTask(currentUser.id, body);
      await renderTasksList();
    } catch (err) {
      window.PremiumUX.toast("Error saving task", "error");
    } finally {
      btn.disabled = false;
    }
  }

  async function renderTasksList() {
    const el = document.getElementById("chatTasksList");
    try {
      const assigned = await window.PremiumUX.apiJson("/api/chat/tasks?scope=assigned-to-me");
      tasks = assigned.data || [];
      updateTasksBadge();

      if (!tasks.length) {
        el.innerHTML = '<div class="chat-empty-state">No tasks</div>';
        return;
      }
      el.innerHTML = tasks
        .map((task) => {
          // Completed tasks are archived and deleted, so every row here is open.
          // A personal task is assigned to yourself, so there is no "from".
          const isPersonal = task.sender_id === task.recipient_id;
          const from = isPersonal ? "Personal" : `From: ${escapeHtml(peerName(task.sender_id))}`;
          const time = formatChatTime(task.created_at);
          return `
<div class="chat-task-item">
  <div class="chat-task-item-from">${from}</div>
  <label class="chat-task-check">
    <input type="checkbox" data-task-id="${task.id}">
    <span class="chat-task-item-body">${escapeHtml(task.body)}</span>
  </label>
  <div class="chat-task-meta">
    <span class="chat-status-pill open">Open</span>
    <span class="chat-message-time">${time}</span>
  </div>
</div>
          `;
        })
        .join("");
      wireTaskCheckboxes(el);
    } catch (err) {
      console.error("[chat] renderTasksList error:", err);
      el.innerHTML = '<div class="chat-empty-state">Error loading tasks</div>';
    }
  }

  function updateTasksBadge() {
    const badge = document.getElementById("tasksBadge");
    if (!badge) return;
    const openCount = tasks.length;
    badge.textContent = openCount;
    badge.hidden = openCount === 0;
  }

  // The checkbox is ticked and disabled optimistically by wireTaskCheckboxes, so
  // a failed write has to undo it in BOTH surfaces. renderTasksList() redraws only
  // the Tasks tab - a tick from a thread bubble used to stay ticked over a write
  // that never happened.
  function revertTaskCheckbox() {
    renderTasksList();
    if (currentThread) loadThreadMessages().catch(() => {});
  }

  // The reason is worth showing: the server passes through the Postgres exception
  // text ("Not a task" / "Unauthorized" / "Task not found") and, when the RPC is
  // missing entirely, the PostgREST code. A fixed string threw all of that away.
  function reportTaskDoneFailure(message) {
    window.PremiumUX.toast(
      message ? `Could not mark task done: ${message}` : "Could not mark task done",
      "error"
    );
  }

  async function markTaskDone(taskId) {
    try {
      if (socket && socket.connected) {
        // task:updated refreshes the thread and the list for both sides.
        socket.emit("task:complete", { taskId }, (res) => {
          if (!res || !res.success) {
            reportTaskDoneFailure(res && res.error);
            revertTaskCheckbox();
          }
        });
      } else {
        await window.PremiumUX.apiJson(`/api/chat/tasks/${taskId}/complete`, { method: "PATCH" });
        if (currentThread) await loadThreadMessages();
        renderTasksList();
      }
    } catch (err) {
      reportTaskDoneFailure(err && err.message);
      revertTaskCheckbox();
    }
  }

  function connectSocket() {
    if (socket) return;

    // /socket.io/socket.io.js is served by the socket.io server, which only
    // exists on a long-running host. Bail out quietly rather than throwing.
    if (typeof io !== "function") {
      console.warn("[chat] socket.io client unavailable - realtime chat disabled");
      return;
    }

    socket = io({ withCredentials: true });

    socket.on("connect", () => {
      console.log("[chat] Socket connected");
      // Events sent while the socket was down (sleep/wake, network blip) are not
      // replayed, so re-read the counts rather than leaving a stale badge.
      // Deliberately no notifications for that backlog: a burst of toasts on
      // wake-from-sleep is worse than none.
      if (hasConnectedOnce) {
        loadUnreadCounts();
        loadConversations();
      }
      hasConnectedOnce = true;
    });

    socket.on("disconnect", () => {
      console.log("[chat] Socket disconnected");
    });

    socket.on("connect_error", (err) => {
      console.error("[chat] Socket error:", err);
      if (String(err).includes("auth")) {
        socket.io.reconnection(false);
        const panel = document.querySelector(".chat-panel");
        if (panel && !panel.hidden) {
          window.PremiumUX.toast("Session expired — refresh to reconnect chat", "error");
        }
      }
    });

    socket.on("message:new", (msg) => {
      const isIncoming = msg.recipient_id === currentUser.id && msg.sender_id !== currentUser.id;

      if (currentThread && isIncoming && msg.sender_id === currentThread.id) {
        const msgsEl = document.getElementById("chatThreadMessages");
        msgsEl.insertAdjacentHTML("beforeend", renderMessage(msg));
        wireTaskCheckboxes(msgsEl);
        msgsEl.scrollTop = msgsEl.scrollHeight;
      }
      loadUnreadCounts();
      // Unconditional: the list and its unread counts must be right the instant
      // the panel opens, so this is deliberately not gated on visibility.
      loadConversations();

      if (isIncoming) {
        const sender = peerName(msg.sender_id);
        announce({
          id: msg.id,
          // The sender's name alone as the title, the way a chat app titles it.
          title: sender,
          body: msg.body,
          iconName: sender,
          tag: "chat-msg-" + msg.sender_id,
          peerId: msg.sender_id,
          name: sender,
          preview: msg.body,
          suppressWhenThreadOpen: true
        });
      }
    });

    socket.on("task:new", (task) => {
      // Refresh an open thread for either side, so the assigner sees it too.
      if (currentThread && (task.sender_id === currentThread.id || task.recipient_id === currentThread.id)) {
        loadThreadMessages();
      }
      // Unconditional: this is what refreshes the Tasks badge, which matters
      // most while the user is looking at some other tab.
      renderTasksList();

      if (task.recipient_id === currentUser.id && task.sender_id !== currentUser.id) {
        loadUnreadCounts();
        const sender = peerName(task.sender_id);
        announce({
          id: task.id,
          title: "Task from " + sender,
          body: task.body,
          iconName: sender,
          tag: "chat-task-" + task.sender_id,
          peerId: task.sender_id,
          name: sender,
          preview: task.body,
          isTask: true
        });
      }
    });

    socket.on("task:updated", (task) => {
      // The assigner's open thread is with the recipient, so match either side -
      // matching only the sender never fires for the person who assigned it.
      if (currentThread && (task.sender_id === currentThread.id || task.recipient_id === currentThread.id)) {
        loadThreadMessages();
      }
      // Unconditional: this is what refreshes the Tasks badge, which matters
      // most while the user is looking at some other tab.
      renderTasksList();
      loadConversations();
    });

    socket.on("unread:sync", (counts) => {
      unreadCounts = counts;
      updateBadge();
    });

    socket.on("presence:update", (data) => {
      const emp = directory.find((e) => e.id === data.userId);
      if (emp) emp.online = data.online;

      const convo = conversations.find((c) => c.peerId === data.userId);
      if (convo) convo.online = data.online;

      if (emp || convo) {
        renderDirectory(document.getElementById("chatPickerSearch")?.value || "");
        renderConversations();
      }
    });
  }

  document.addEventListener("DOMContentLoaded", init);
})(window);
