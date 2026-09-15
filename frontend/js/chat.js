((window) => {
  let socket = null;
  let socketClientPromise = null;
  let currentUser = null;
  // currentThread.id is a conversation id (not a peer id) everywhere in this
  // file now. For a 1:1 thread, currentThread.peerId carries the other
  // person's user id - task assignment (still 1:1-only) needs that, not the
  // conversation id.
  let currentThread = null;
  let directory = [];
  let conversations = [];
  let unreadCounts = { totalUnread: 0, byConversation: {} };
  let tasks = [];
  let taskScope = "assigned-to-me";
  let threadLinkedOrder = null;
  let personalLinkedOrder = null;
  let orderSearchTimer = null;
  let orderSearchVersion = 0;
  let hasConnectedOnce = false;
  let directoryLoaded = false;
  let unreadPollTimer = null;
  // Cursor-based thread pagination: the oldest currently-rendered message's
  // timestamp doubles as the `before` cursor for the next "load older" page.
  let oldestMessageCursor = null;
  let hasMoreOlderMessages = true;
  let isLoadingOlderMessages = false;
  // Monotonically invalidates thread fetches when the user switches chats or
  // a newer refresh starts before an older response returns.
  let threadLoadVersion = 0;
  // Checked state for the group-creation modal's member list.
  let selectedGroupMemberIds = new Set();
  // The file staged for the next send (from the attach button or a drop) -
  // held here rather than only in the <input> so a drag-and-drop drop can
  // stage a file too, and so the preview chip's "x" can clear it.
  let stagedFile = null;
  const THREAD_PAGE_SIZE = 20;
  const MAX_ATTACHMENT_BYTES = 10 * 1024 * 1024;
  // Mirrors CHAT_ATTACHMENT_TYPES / chatAttachmentType() in
  // backend/services/chatConversations.js.
  const XLSX_TYPE = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";
  const ALLOWED_ATTACHMENT_TYPES = new Set([
    "application/pdf",
    "text/csv",
    "application/vnd.ms-excel",
    XLSX_TYPE,
    "image/png",
    "image/jpeg",
    "image/gif",
    "image/webp"
  ]);
  const ATTACHMENT_TYPE_BY_EXTENSION = {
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
  const SPREADSHEET_TYPES = new Set(["text/csv", "application/vnd.ms-excel", XLSX_TYPE]);
  const UNREAD_POLL_MS = 45000;
  // Notification icons are per-sender, so they are worth building once.
  const avatarIconCache = new Map();

  const NOTIFIED_KEY = "glasafe-chat-notified";
  const NOTIFY_SNOOZE_KEY = "glasafe-chat-notify-snoozed";
  // Persisted manual panel size (px, written by wirePanelResize's drag handler
  // and read on every mount). Chat-widget-only: nothing else may read it.
  const PANEL_SIZE_KEY = "glasafe-chat-panel-size";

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

  // Wraps http(s) URLs in a clickable, new-tab anchor. Must run AFTER
  // escapeHtml() - it only ever matches plain URL substrings that survive
  // escaping untouched, so there is no double-escaping/injection risk from
  // operating on already-escaped text.
  function linkifyText(escapedText) {
    return escapedText.replace(
      /(https?:\/\/[^\s<]+)/g,
      (url) => `<a href="${url}" target="_blank" rel="noopener noreferrer">${url}</a>`
    );
  }

  function formatFileSize(bytes) {
    const n = Number(bytes) || 0;
    if (n < 1024) return `${n} B`;
    if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
    return `${(n / (1024 * 1024)).toFixed(1)} MB`;
  }

  function isImageAttachment(type) {
    return String(type || "").startsWith("image/");
  }

  // Every allowed attachment (image, PDF, CSV, Excel) can also be assigned as
  // a 1:1 task. The server accepts the same set in POST /api/chat/tasks/attachment.
  function isTaskAttachment(type) {
    return ALLOWED_ATTACHMENT_TYPES.has(type);
  }

  // Wording for a task that has a file but no text: what the thread heading,
  // the Tasks tab row and the notification show instead of the missing text.
  function taskFileLabel(type) {
    if (type === "application/pdf") return { noun: "a PDF", row: "PDF task", note: "📄 PDF" };
    if (SPREADSHEET_TYPES.has(type)) return { noun: "a spreadsheet", row: "Spreadsheet task", note: "📊 Spreadsheet" };
    return { noun: "an image", row: "Image task", note: "📷 Image" };
  }

  // Windows browsers often hand over a CSV/Excel file with no type,
  // application/octet-stream or text/plain (it depends on what's installed).
  // Re-type such a file from its extension so it passes the checks and is sent
  // - and stored - under its real type. Known types pass through untouched.
  function withKnownType(file) {
    if (!file || ALLOWED_ATTACHMENT_TYPES.has(file.type)) return file;
    const ext = String(file.name || "").toLowerCase().split(".").pop();
    const type = ATTACHMENT_TYPE_BY_EXTENSION[ext];
    return type ? new File([file], file.name, { type }) : file;
  }

  // Images are shrunk in the browser before upload (both image messages and
  // image tasks): longest side capped at SHRINK_MAX_EDGE, re-encoded as JPEG.
  // A phone photo or AI image of ~1 MB typically lands at 100-250 KB, which
  // makes the upload, the Storage read and every thumbnail render faster while
  // keeping label text readable. GIFs are left alone (animation) and so are
  // small files (no real gain). Any failure sends the original unchanged -
  // compression must never be the reason a send fails.
  const SHRINK_MAX_EDGE = 1600;
  const SHRINK_MIN_BYTES = 300 * 1024;
  const SHRINK_JPEG_QUALITY = 0.85;

  async function shrinkImageForUpload(file) {
    if (!file || !isImageAttachment(file.type) || file.type === "image/gif") return file;
    if (file.size < SHRINK_MIN_BYTES || typeof window.createImageBitmap !== "function") return file;

    let bitmap = null;
    try {
      bitmap = await window.createImageBitmap(file);
      const scale = Math.min(1, SHRINK_MAX_EDGE / Math.max(bitmap.width, bitmap.height));
      const canvas = document.createElement("canvas");
      canvas.width = Math.max(1, Math.round(bitmap.width * scale));
      canvas.height = Math.max(1, Math.round(bitmap.height * scale));
      const ctx = canvas.getContext("2d");
      // JPEG has no alpha - paint white first so transparent PNG areas don't go black.
      ctx.fillStyle = "#fff";
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);

      const blob = await new Promise((resolve) => canvas.toBlob(resolve, "image/jpeg", SHRINK_JPEG_QUALITY));
      if (!blob || blob.size >= file.size) return file;
      const baseName = String(file.name || "image").replace(/\.[^.]+$/, "") || "image";
      return new File([blob], `${baseName}.jpg`, { type: "image/jpeg" });
    } catch (err) {
      return file;
    } finally {
      if (bitmap && typeof bitmap.close === "function") bitmap.close();
    }
  }

  function isAllowedAttachment(file) {
    return !!file && ALLOWED_ATTACHMENT_TYPES.has(file.type) && file.size <= MAX_ATTACHMENT_BYTES;
  }

  function rejectAttachment(file) {
    if (!file) return;
    if (file.size > MAX_ATTACHMENT_BYTES) {
      window.PremiumUX.toast("File is larger than the 10 MB limit", "error");
    } else {
      window.PremiumUX.toast("Only images, PDF, CSV and Excel files can be attached", "error");
    }
  }

  // The one way a picked, dropped or pasted file enters the composer.
  function tryStageFile(file) {
    if (!file) return;
    const typed = withKnownType(file);
    if (isAllowedAttachment(typed)) stageFile(typed);
    else rejectAttachment(typed);
  }

  // Puts a file in the composer's "about to send" state: shows the preview
  // chip. Assign Task stays available (in 1:1 chats) - any staged file can
  // become a task carrying that file, see assignAttachmentTask.
  function stageFile(file) {
    stagedFile = file;
    const preview = document.getElementById("chatAttachPreview");
    const assignBtn = document.getElementById("chatAssignBtn");
    preview.hidden = false;
    preview.innerHTML = `
<span class="chat-attach-preview__name">${escapeHtml(file.name)}</span>
<span class="chat-attach-preview__size">${formatFileSize(file.size)}</span>
<button type="button" class="chat-attach-preview__remove" aria-label="Remove attachment" title="Remove attachment">&times;</button>
    `;
    preview.querySelector(".chat-attach-preview__remove").addEventListener("click", clearStagedFile);
    // Group threads never show Assign Task regardless (see openThread).
    if (assignBtn) {
      assignBtn.hidden = !!(currentThread && currentThread.isGroup) || !isTaskAttachment(file.type);
    }
  }

  function clearStagedFile() {
    stagedFile = null;
    const preview = document.getElementById("chatAttachPreview");
    const attachInput = document.getElementById("chatAttachInput");
    const assignBtn = document.getElementById("chatAssignBtn");
    if (preview) {
      preview.hidden = true;
      preview.innerHTML = "";
    }
    if (attachInput) attachInput.value = "";
    // Group threads never show Assign Task regardless (see openThread).
    if (assignBtn) assignBtn.hidden = !!(currentThread && currentThread.isGroup);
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

  // Lightweight by design: only the icon/badge and a current-user check run on
  // every page load. Conversations, the directory, tasks, and the socket are
  // all deferred until the user actually opens the chat panel (openChatPanel)
  // or the relevant tab/button, so a page view that never touches chat pays
  // for exactly one cheap request.
  async function init() {
    try {
      currentUser = await window.PremiumUX.fetchCurrentUser();
      if (!currentUser) return;

      injectChatWidget();
      await loadUnreadCounts();
      // Keeps the badge live even if the user never opens the panel; the
      // socket (once connected on first open) takes over from here.
      startUnreadPolling();
    } catch (err) {
      console.error("[chat] init error:", err);
    }
  }

  function startUnreadPolling() {
    if (unreadPollTimer) return;
    unreadPollTimer = window.setInterval(loadUnreadCounts, UNREAD_POLL_MS);
  }

  function stopUnreadPolling() {
    if (!unreadPollTimer) return;
    window.clearInterval(unreadPollTimer);
    unreadPollTimer = null;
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
        <button type="button" class="chat-header-back" id="chatParticipantsToggle" hidden aria-label="Participants" title="Participants">&#128101;</button>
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
        <button type="button" class="chat-compose-btn" id="chatGroupBtn" aria-label="New group" title="New group">
          <svg width="40" height="40" viewBox="0 0 24 24" fill="none" aria-hidden="true">
            <circle cx="9" cy="8" r="3" stroke="currentColor" stroke-width="1.7"/>
            <circle cx="16.5" cy="9.5" r="2.5" stroke="currentColor" stroke-width="1.7"/>
            <path d="M3.5 19c0-3 2.5-5 5.5-5s5.5 2 5.5 5" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"/>
            <path d="M14.5 14.5c2.4.3 4 2 4 4.5" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"/>
          </svg>
        </button>
        <button type="button" class="chat-compose-btn" id="chatComposeBtn" aria-label="New message" title="New message">
          <svg width="40" height="40" viewBox="0 0 24 24" fill="none" aria-hidden="true">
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
        <div class="chat-participants-panel" id="chatParticipantsPanel" hidden></div>
        <div class="chat-thread-input">
          <div class="chat-composer-input-wrap" id="chatComposerWrap">
            <textarea class="chat-input-field" id="chatMessageInput" placeholder="Type a message or task..." rows="1"></textarea>
            <button type="button" class="chat-attach-btn" id="chatAttachBtn" aria-label="Attach file" title="Attach file (image, PDF, CSV or Excel) — or paste an image with Ctrl+V">
              <svg width="34" height="34" viewBox="0 0 24 24" fill="none" aria-hidden="true">
                <path d="M6 3.5h8l5 5V19a1.5 1.5 0 0 1-1.5 1.5h-11A1.5 1.5 0 0 1 5 19V5a1.5 1.5 0 0 1 1.5-1.5Z" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round"/>
                <path d="M14 3.5V8a1 1 0 0 0 1 1h4.5" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round"/>
                <path d="M12 17v-6M12 11l-2.4 2.4M12 11l2.4 2.4" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"/>
                <path d="M9.2 15.5h5.6" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"/>
              </svg>
            </button>
            <input type="file" id="chatAttachInput" accept=".pdf,.csv,.xls,.xlsx,image/png,image/jpeg,image/gif,image/webp" hidden>
          </div>
          <div class="chat-order-chip" id="chatOrderChip" hidden></div>
          <div class="chat-order-suggestions" id="chatOrderSuggestions" hidden></div>
          <div class="chat-attach-preview" id="chatAttachPreview" hidden></div>
          <div class="chat-thread-actions">
            <button type="button" class="chat-send-btn chat-btn-outline" id="chatAssignBtn">Assign Task</button>
            <button type="button" class="chat-send-btn chat-btn-primary" id="chatSendBtn">Send</button>
          </div>
        </div>
      </div>
      <div class="chat-group-modal" id="chatGroupModal" hidden>
        <div class="chat-group-modal__body">
          <div class="chat-group-modal__header">
            <span>New group</span>
            <button type="button" class="chat-thread-back" id="chatGroupModalClose">Cancel</button>
          </div>
          <input type="text" class="chat-input-field" id="chatGroupTitleInput" placeholder="Group name">
          <input type="text" class="chat-input-field" id="chatGroupMemberSearch" placeholder="Search people...">
          <div class="chat-directory" id="chatGroupMemberList"></div>
          <button type="button" class="chat-send-btn chat-btn-primary" id="chatGroupCreateBtn">Create group</button>
        </div>
      </div>
    </div>
    <div class="chat-panel__body" data-view="tasks" style="display: none;">
      <div class="chat-task-tabs" id="chatTaskTabs" role="tablist" aria-label="Task views">
        <button type="button" class="chat-task-tab" data-task-scope="self">Self</button>
        <button type="button" class="chat-task-tab active" data-task-scope="assigned-to-me">Assigned to me</button>
        <button type="button" class="chat-task-tab" data-task-scope="others">Others</button>
      </div>
      <div class="chat-task-new" id="chatTaskNew" hidden>
        <input type="text" class="chat-input-field" id="chatTaskInput" placeholder="New task...">
        <button class="chat-send-btn" id="chatTaskSave">Save</button>
      </div>
      <div class="chat-order-chip" id="chatPersonalOrderChip" hidden></div>
      <div class="chat-order-suggestions" id="chatPersonalOrderSuggestions" hidden></div>
      <div class="chat-tasks-list" id="chatTasksList"></div>
    </div>
    <button type="button" class="chat-resize-handle chat-resize-handle--corner" aria-hidden="true" tabindex="-1" title="Drag to resize"></button>
  </div>
</div>
    `;
    navAccount.insertAdjacentHTML("afterbegin", html);
    applyStoredPanelSize();
    wirePanelResize();
    wireEventListeners();
  }

  function wireEventListeners() {
    const toggle = document.getElementById("chatToggle");
    // The panel element itself is owned by wirePanelResize(); this function only
    // reads it for the outside-click and Escape close paths.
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
    const taskTabs = document.querySelectorAll(".chat-task-tab");
    const participantsToggle = document.getElementById("chatParticipantsToggle");
    const groupBtn = document.getElementById("chatGroupBtn");
    const groupModal = document.getElementById("chatGroupModal");
    const groupModalClose = document.getElementById("chatGroupModalClose");
    const groupTitleInput = document.getElementById("chatGroupTitleInput");
    const groupMemberSearch = document.getElementById("chatGroupMemberSearch");
    const groupCreateBtn = document.getElementById("chatGroupCreateBtn");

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
      if (e.target && e.target.closest && e.target.closest(".chat-order-suggestions, .chat-order-chip")) return;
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
      personalLinkedOrder = null;
      renderOrderChip("personal");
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
    taskTabs.forEach((tab) => tab.addEventListener("click", () => {
      taskScope = tab.dataset.taskScope;
      taskTabs.forEach((item) => item.classList.toggle("active", item === tab));
      renderTasksList();
    }));

    threadBack.addEventListener("click", () => {
      currentThread = null;
      showChatSubview("list");
      loadConversations();
    });

    composeBtn.addEventListener("click", async () => {
      switchToView("chat");
      showChatSubview("picker");
      pickerSearch.value = "";
      if (!directoryLoaded) {
        directoryLoaded = true;
        await loadDirectory();
      }
      renderDirectory();
      pickerSearch.focus();
    });

    pickerBack.addEventListener("click", () => showChatSubview("list"));
    pickerSearch.addEventListener("input", () => renderDirectory(pickerSearch.value));

    participantsToggle.addEventListener("click", (e) => {
      e.stopPropagation();
      const p = document.getElementById("chatParticipantsPanel");
      if (p) p.hidden = !p.hidden;
    });

    groupBtn.addEventListener("click", async () => {
      selectedGroupMemberIds = new Set();
      groupTitleInput.value = "";
      groupMemberSearch.value = "";
      if (!directoryLoaded) {
        directoryLoaded = true;
        await loadDirectory();
      }
      renderGroupMemberList();
      groupModal.hidden = false;
      groupTitleInput.focus();
    });

    groupModalClose.addEventListener("click", () => {
      groupModal.hidden = true;
    });

    groupMemberSearch.addEventListener("input", () => renderGroupMemberList(groupMemberSearch.value));

    groupCreateBtn.addEventListener("click", () => createGroup());

    const notifyPill = document.getElementById("chatNotifyPill");
    notifyPill.addEventListener("click", (e) => {
      // The document-level handler below closes the panel on any outside click.
      e.stopPropagation();
      handleNotifyPillClick();
    });
    refreshNotifyAffordances();

    sendBtn.addEventListener("click", sendMessage);
    assignBtn.addEventListener("click", assignFromThread);
    const resizeComposer = () => {
      msgInput.style.height = "44px";
      msgInput.style.height = `${Math.min(msgInput.scrollHeight, 96)}px`;
    };
    msgInput.addEventListener("input", resizeComposer);
    msgInput.addEventListener("input", () => searchOrderSuggestions(msgInput, "thread"));
    taskInput.addEventListener("input", () => searchOrderSuggestions(taskInput, "personal"));
    msgInput.addEventListener("keydown", (e) => {
      if (e.key === "Enter" && !e.shiftKey) {
        e.preventDefault();
        sendMessage();
      }
    });

    wireAttachmentInput();
  }

  // The first image on a paste's clipboard, or null. Returns null when the
  // clipboard also carries real text: Excel/Word put a picture of the copied
  // cells next to the text, and pasting cells must still paste the text.
  // Screenshots (Win+Shift+S) and a browser's "Copy image" carry no text.
  function imageFromClipboard(clipboardData) {
    if (!clipboardData) return null;
    const text = typeof clipboardData.getData === "function" ? clipboardData.getData("text/plain") : "";
    if (text && text.trim()) return null;

    for (const item of Array.from(clipboardData.items || [])) {
      if (item.kind === "file" && isImageAttachment(item.type)) {
        const file = item.getAsFile();
        if (file) return file;
      }
    }
    return Array.from(clipboardData.files || []).find((f) => isImageAttachment(f.type)) || null;
  }

  // Clipboard images arrive as a generic "image.png" - give them a name that
  // reads sensibly in the preview chip, the thread and Storage.
  function namePastedImage(file) {
    const pad = (n) => String(n).padStart(2, "0");
    const d = new Date();
    const stamp = `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}-${pad(d.getHours())}${pad(d.getMinutes())}${pad(d.getSeconds())}`;
    const ext = (String(file.type).split("/")[1] || "png").replace("jpeg", "jpg");
    return new File([file], `pasted-image-${stamp}.${ext}`, { type: file.type });
  }

  // Click-to-browse, drag-and-drop and Ctrl+V paste all stage a file the same
  // way; only the source of the File object differs (the <input>, the drop
  // event, or the clipboard).
  function wireAttachmentInput() {
    const attachBtn = document.getElementById("chatAttachBtn");
    const attachInput = document.getElementById("chatAttachInput");
    const wrap = document.getElementById("chatComposerWrap");
    const thread = document.getElementById("chatThread");
    if (!attachBtn || !attachInput || !wrap) return;

    // On the whole thread view, so a paste works wherever focus sits in it
    // (normally the message box). Only an image is taken over - any other
    // paste falls through to the browser's normal text paste.
    if (thread) {
      thread.addEventListener("paste", (e) => {
        if (!currentThread) return;
        const image = imageFromClipboard(e.clipboardData);
        if (!image) return;
        e.preventDefault();
        tryStageFile(namePastedImage(image));
      });
    }

    attachBtn.addEventListener("click", () => attachInput.click());
    attachInput.addEventListener("change", () => {
      tryStageFile(attachInput.files && attachInput.files[0]);
      attachInput.value = "";
    });

    let dragDepth = 0;
    wrap.addEventListener("dragover", (e) => {
      e.preventDefault();
    });
    wrap.addEventListener("dragenter", (e) => {
      e.preventDefault();
      dragDepth += 1;
      wrap.classList.add("dragover");
    });
    wrap.addEventListener("dragleave", () => {
      dragDepth = Math.max(0, dragDepth - 1);
      if (dragDepth === 0) wrap.classList.remove("dragover");
    });
    wrap.addEventListener("drop", (e) => {
      e.preventDefault();
      dragDepth = 0;
      wrap.classList.remove("dragover");
      tryStageFile(e.dataTransfer.files && e.dataTransfer.files[0]);
    });
  }

  // ---- Manual panel resize --------------------------------------------------

  // The panel is right- and top-anchored (`.chat-panel` in chat.css), so the
  // bottom-left corner grows it left and down. Everything here touches only
  // #chatPanel's two sizing custom properties and localStorage.

  // Ceiling for width uses the live viewport: at mount (or on a later window
  // resize) a stored 560px on a 1024px screen with the nav's other buttons
  // still needs room, so the stored value is a preference, never a guarantee.
  function panelSizeCeilings() {
    const vw = window.innerWidth || 0;
    const vh = window.innerHeight || 0;
    return {
      w: Math.min(560, Math.max(0, vw - 40)),
      h: Math.min(760, Math.max(0, vh - 110))
    };
  }

  function clampPanelSize(w, h) {
    const ceil = panelSizeCeilings();
    return {
      w: Math.min(ceil.w, Math.max(340, Math.round(w))),
      h: Math.min(ceil.h, Math.max(420, Math.round(h)))
    };
  }

  function applyPanelSize(w, h) {
    const panel = document.getElementById("chatPanel");
    if (!panel) return;
    panel.style.setProperty("--chat-panel-w", `${w}px`);
    panel.style.setProperty("--chat-panel-h", `${h}px`);
  }

  // Read once per widget mount; a malformed or clamped-out stored value simply
  // falls through to the CSS defaults (420x600).
  function applyStoredPanelSize() {
    try {
      const raw = window.localStorage.getItem(PANEL_SIZE_KEY);
      if (!raw) return;
      const size = JSON.parse(raw);
      if (!size || typeof size.w !== "number" || typeof size.h !== "number" ||
          !isFinite(size.w) || !isFinite(size.h)) {
        return;
      }
      const { w, h } = clampPanelSize(size.w, size.h);
      applyPanelSize(w, h);
    } catch (err) {
      // Storage disabled or corrupt JSON - defaults are fine.
    }
  }

  function storePanelSize(w, h) {
    try {
      window.localStorage.setItem(PANEL_SIZE_KEY, JSON.stringify({ w, h }));
    } catch (err) {
      // Storage disabled - resizing still works for this session.
    }
  }

  // Only these keys are removed; the badge/notification/dedup keys share the
  // localStorage but are never touched from here.
  function resetPanelSize() {
    try {
      window.localStorage.removeItem(PANEL_SIZE_KEY);
    } catch (err) {
      // Storage disabled - nothing to clear.
    }
    const panel = document.getElementById("chatPanel");
    if (panel) {
      panel.style.removeProperty("--chat-panel-w");
      panel.style.removeProperty("--chat-panel-h");
    }
  }

  // Pointer Events rather than mouse events: one code path covers mouse,
  // touch and pen (the handles also carry touch-action: none so a touch drag
  // is never mistaken for a page scroll).
  function wirePanelResize() {
    const panel = document.getElementById("chatPanel");
    const widget = document.querySelector(".chat-widget");
    if (!panel || !widget || panel.dataset.resizeWired === "true") return;
    panel.dataset.resizeWired = "true";

    const start = { x: 0, y: 0, w: 0, h: 0 };
    let active = false;

    const onMove = (e) => {
      if (!active) return;
      const dx = start.x - e.clientX;
      const dy = e.clientY - start.y;
      const next = clampPanelSize(
        start.w + dx,
        start.h + dy
      );
      applyPanelSize(next.w, next.h);
    };

    const onUp = () => {
      if (!active) return;
      const width = parseFloat(panel.style.getPropertyValue("--chat-panel-w")) || 420;
      const height = parseFloat(panel.style.getPropertyValue("--chat-panel-h")) || 600;
      active = false;
      panel.classList.remove("chat-panel--resizing");
      document.body.classList.remove("chat-resizing-nwse");
      try {
        document.removeEventListener("pointermove", onMove);
        document.removeEventListener("pointerup", onUp);
        document.removeEventListener("pointercancel", onUp);
      } catch (err) {
        // Older engines without pointer events - nothing to clean up.
      }
      storePanelSize(width, height);
    };

    const onDown = (e) => {
      if (e.button !== undefined && e.button !== 0) return;
      // Match the drag origin against the CURRENT size (the inline custom
      // property, not a stale start snapshot).
      const width = parseFloat(panel.style.getPropertyValue("--chat-panel-w")) || panel.offsetWidth || 420;
      const height = parseFloat(panel.style.getPropertyValue("--chat-panel-h")) || panel.offsetHeight || 600;
      start.x = e.clientX;
      start.y = e.clientY;
      start.w = width;
      start.h = height;
      active = true;
      panel.classList.add("chat-panel--resizing");
      document.body.classList.add("chat-resizing-nwse");
      document.addEventListener("pointermove", onMove);
      document.addEventListener("pointerup", onUp);
      document.addEventListener("pointercancel", onUp);
      e.preventDefault();
    };

    panel.querySelector(".chat-resize-handle--corner")?.addEventListener("pointerdown", onDown);
  }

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
    // Re-apply (and re-clamp) the stored size on every open: a saved size can
    // outlive a window that has since shrunk, and the toggle's own click
    // handler stops propagation, so this cannot hang off a widget listener.
    applyStoredPanelSize();
    if (!currentThread) showChatSubview("list");
    loadConversations();
    // connectSocket() no-ops on every open after the first (it bails out
    // immediately if `socket` is already set) - opening the panel is the
    // one trigger for both, deferred from page load.
    connectSocket();
    // peerName() (used to label incoming message/task notifications) reads
    // this directory, and the socket above is the only way a notification
    // can arrive - so the roster has to be in place by the same first open,
    // not deferred all the way to the New Message picker.
    if (!directoryLoaded) {
      directoryLoaded = true;
      loadDirectory();
    }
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
    personalLinkedOrder = null;
    renderOrderChip("personal");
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
    if (view !== "thread") {
      const p = document.getElementById("chatParticipantsPanel");
      if (p) p.hidden = true;
    }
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
      ctx.font = '700 76px system-ui, -apple-system, "Segoe UI", sans-serif';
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
  // into that conversation. `opts` is the same object announce() was given -
  // it carries conversationId/isGroup/peerId/threadName so a click can reopen
  // the exact thread without a directory round trip.
  function openChatFromNotification(opts) {
    try {
      window.focus();
    } catch (err) {
      // A blocked focus() is not worth failing the rest of the handler over.
    }
    openChatPanel();
    switchToView("chat");
    if (opts && opts.conversationId) {
      openThread(opts.conversationId, opts.threadName, {
        isGroup: opts.isGroup,
        peerId: opts.peerId,
        memberIds: opts.memberIds
      });
    }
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
        openChatFromNotification(opts);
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
      openChatFromNotification(opts);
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
    if (opts.suppressWhenThreadOpen && currentThread && currentThread.id === opts.conversationId) return;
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

  // Up to three overlapping initials discs for a group row.
  function renderStackedAvatars(members) {
    const shown = (members || []).slice(0, 3);
    return `<span class="chat-avatar-stack">${shown
      .map((m) => `<span class="chat-avatar chat-avatar-sm">${initials(m.employeeName)}</span>`)
      .join("")}</span>`;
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
        const isGroup = convo.isGroup;
        const displayName = isGroup ? convo.title : convo.employee_name;
        const lastFromMe = convo.lastMessageSenderId === currentUser.id;

        let preview = convo.lastMessage || "";
        if (isGroup && convo.lastMessageSenderId) {
          const senderLabel = lastFromMe ? "You" : convo.lastMessageSenderName || "Someone";
          preview = `${senderLabel}: ${preview}`;
        } else if (lastFromMe) {
          preview = `You: ${preview}`;
        }

        const avatarHtml = isGroup
          ? renderStackedAvatars(convo.members)
          : `<span class="chat-avatar chat-avatar-sm">${initials(displayName)}</span>
             <span class="chat-presence-dot ${convo.online ? "online" : "offline"}"></span>`;

        return `
<div class="chat-conversation-item" data-conversation-id="${convo.id}">
  <div class="chat-directory-item-name">
    ${avatarHtml}
    ${escapeHtml(displayName)}
    ${isGroup ? '<span class="chat-group-badge">GROUP</span>' : ""}
    ${convo.unread ? `<span class="chat-badge">${convo.unread}</span>` : ""}
    <span class="chat-conversation-actions">
      <button type="button" class="chat-conversation-remove" aria-label="Remove from list" title="Remove from list">×</button>
    </span>
  </div>
  <div class="chat-conversation-preview">${escapeHtml(preview)}</div>
  <div class="chat-message-time">${formatChatTime(convo.lastMessageAt)}</div>
</div>
        `;
      })
      .join("");

    el.querySelectorAll(".chat-conversation-item").forEach((item) => {
      item.addEventListener("click", () => {
        const convo = conversations.find((c) => c.id === item.dataset.conversationId);
        if (!convo) return;
        openThread(convo.id, convo.isGroup ? convo.title : convo.employee_name, {
          isGroup: convo.isGroup,
          peerId: convo.peerId,
          memberIds: convo.memberIds
        });
      });

      item.querySelectorAll(".chat-conversation-remove").forEach((btn) => {
        btn.addEventListener("click", (e) => {
          // Without this the row's own handler also fires and opens the thread.
          e.stopPropagation();
          hideConversation(item.dataset.conversationId, item);
        });
      });
    });
  }

  // Removes the conversation from this user's list only - no message is
  // deleted, so re-opening it from the compose picker still shows everything.
  async function hideConversation(conversationId, item) {
    try {
      await window.PremiumUX.apiJson(`/api/chat/conversations/${conversationId}`, { method: "DELETE" });
      conversations = conversations.filter((c) => c.id !== conversationId);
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

  function orderToken(value) {
    const match = String(value || "").match(/(?:^|\s)\/(\d{3,})$/);
    return match ? match[1] : null;
  }

  function renderOrderChip(type) {
    const selected = type === "thread" ? threadLinkedOrder : personalLinkedOrder;
    const chip = document.getElementById(type === "thread" ? "chatOrderChip" : "chatPersonalOrderChip");
    if (!chip) return;
    chip.hidden = !selected;
    chip.innerHTML = selected ? `Linked order <strong>#${escapeHtml(selected.order_id_clean)}</strong><button type="button" aria-label="Remove order link">&times;</button>` : "";
    if (selected) chip.querySelector("button").addEventListener("click", (event) => {
      event.preventDefault();
      event.stopPropagation();
      if (type === "thread") threadLinkedOrder = null; else personalLinkedOrder = null;
      renderOrderChip(type);
    });
  }

  function hideOrderSuggestions(type) {
    const el = document.getElementById(type === "thread" ? "chatOrderSuggestions" : "chatPersonalOrderSuggestions");
    if (el) { el.hidden = true; el.innerHTML = ""; }
  }

  async function searchOrderSuggestions(input, type) {
    const prefix = orderToken(input.value);
    const el = document.getElementById(type === "thread" ? "chatOrderSuggestions" : "chatPersonalOrderSuggestions");
    if (!el || !prefix || prefix.length < 3) { hideOrderSuggestions(type); return; }
    clearTimeout(orderSearchTimer);
    const version = ++orderSearchVersion;
    orderSearchTimer = setTimeout(async () => {
      try {
        const res = await window.PremiumUX.apiJson(`/api/chat/order-search?q=${encodeURIComponent(prefix)}`);
        if (version !== orderSearchVersion) return;
        const rows = res.data || [];
        el.innerHTML = rows.length ? rows.map((row) => `<button type="button" data-order="${escapeHtml(row.order_id_clean)}"><strong>#${escapeHtml(row.order_id_clean)}</strong><span>${escapeHtml(row.customer_name || row.shopify_status || "Order")}</span></button>`).join("") : '<div class="chat-order-empty">No matching orders</div>';
        el.hidden = false;
        el.querySelectorAll("button[data-order]").forEach((button) => button.addEventListener("click", (event) => {
          event.preventDefault();
          event.stopPropagation();
          const row = rows.find((item) => item.order_id_clean === button.dataset.order);
          if (type === "thread") threadLinkedOrder = row; else personalLinkedOrder = row;
          input.value = input.value.replace(/(?:^|\s)\/\d{3,}$/, "").trimEnd() + " ";
          hideOrderSuggestions(type); renderOrderChip(type); input.focus();
        }));
      } catch (_) { hideOrderSuggestions(type); }
    }, 250);
  }

  async function resolveTaskOrder(value, selected) {
    if (selected) return selected.order_id_clean;
    const token = orderToken(value);
    if (!token) return null;
    const res = await window.PremiumUX.apiJson(`/api/chat/order-search?q=${encodeURIComponent(token)}&exact=1`);
    if ((res.data || []).length !== 1) throw new Error("Select a matching order before assigning the task");
    return res.data[0].order_id_clean;
  }

  function renderTaskOrder(task) {
    return task.linked_order_id ? `<div class="chat-task-order">Order #${escapeHtml(task.linked_order_id)}</div>` : "";
  }

  function wireTaskAcknowledgements(container) {
    container.querySelectorAll(".chat-task-acknowledge").forEach((button) => button.addEventListener("click", () => acknowledgeTask(button.dataset.taskId)));
  }

  // Socket events already contain enough data to update the sidebar. Keep the
  // current tab responsive and avoid re-fetching every conversation/count on
  // every message (the old path produced an N+1 query storm).
  function applyMessageToLocalState(msg) {
    if (!msg || !msg.conversation_id) return;
    const convo = conversations.find((item) => item.id === msg.conversation_id);
    if (!convo) {
      loadConversations();
      loadUnreadCounts();
      return;
    }
    convo.lastMessage = msg.body || (msg.attachment_name ? `📎 ${msg.attachment_name}` : "");
    convo.lastMessageAt = msg.created_at;
    convo.lastMessageSenderId = msg.sender_id;
    const isOpen = currentThread && currentThread.id === msg.conversation_id;
    if (msg.sender_id !== currentUser.id && !isOpen) {
      convo.unread = (convo.unread || 0) + 1;
      unreadCounts.totalUnread += 1;
      unreadCounts.byConversation[msg.conversation_id] =
        (unreadCounts.byConversation[msg.conversation_id] || 0) + 1;
      updateBadge();
    }
    renderConversations();
  }

  async function markCurrentConversationRead(conversationId) {
    if (!conversationId) return;
    try {
      if (socket && socket.connected) {
        socket.emit("thread:read", { conversationId });
      } else {
        await window.PremiumUX.apiJson(`/api/chat/conversations/${conversationId}/read`, { method: "POST" });
        await loadUnreadCounts();
      }
    } catch (err) {
      console.error("[chat] mark read error:", err);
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

  // Renders the "new message" picker - the only place the full roster appears
  // as single-click-to-open rows (the group modal below reuses the same
  // directory data as a checkbox list instead).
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
        if (emp) openDirectThread(emp.id, emp.employee_name);
      });
    });
  }

  function renderGroupMemberList(filter = "") {
    const el = document.getElementById("chatGroupMemberList");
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
<label class="chat-directory-item chat-directory-item--checkable">
  <input type="checkbox" class="chat-group-member-checkbox" value="${emp.id}" ${
          selectedGroupMemberIds.has(emp.id) ? "checked" : ""
        }>
  <span class="chat-directory-item-name">
    <span class="chat-avatar chat-avatar-sm">${initials(emp.employee_name)}</span>
    ${escapeHtml(emp.employee_name)}
  </span>
</label>
      `
      )
      .join("");

    el.querySelectorAll(".chat-group-member-checkbox").forEach((box) => {
      box.addEventListener("change", () => {
        if (box.checked) selectedGroupMemberIds.add(box.value);
        else selectedGroupMemberIds.delete(box.value);
      });
    });
  }

  async function createGroup() {
    const titleInput = document.getElementById("chatGroupTitleInput");
    const createBtn = document.getElementById("chatGroupCreateBtn");
    const modal = document.getElementById("chatGroupModal");
    const title = titleInput.value.trim();
    const memberIds = [...selectedGroupMemberIds];

    if (!title) {
      window.PremiumUX.toast("Group name is required", "error");
      return;
    }
    if (!memberIds.length) {
      window.PremiumUX.toast("Select at least one person", "error");
      return;
    }

    createBtn.disabled = true;
    try {
      const res = await window.PremiumUX.apiJson("/api/chat/conversations/group", {
        method: "POST",
        body: JSON.stringify({ title, memberIds })
      });
      modal.hidden = true;
      switchToView("chat");
      await openThread(res.data.id, title, {
        isGroup: true,
        memberIds: [currentUser.id, ...memberIds]
      });
      loadConversations();
    } catch (err) {
      window.PremiumUX.toast("Could not create group", "error");
    } finally {
      createBtn.disabled = false;
    }
  }

  // Get-or-create the 1:1 conversation with peerId. The directory picker only
  // knows a person, not a conversation id.
  async function openDirectThread(peerId, name) {
    try {
      const res = await window.PremiumUX.apiJson("/api/chat/conversations/direct", {
        method: "POST",
        body: JSON.stringify({ peerId })
      });
      await openThread(res.data.id, name, {
        isGroup: false,
        peerId,
        memberIds: [currentUser.id, peerId]
      });
    } catch (err) {
      window.PremiumUX.toast("Could not open conversation", "error");
    }
  }

  // Takes a conversation id, not a peer id. `meta.peerId` is only set for a
  // 1:1 thread and is what task assignment (still 1:1-only) uses as the
  // recipient - the conversation id itself is never a valid task recipient.
  async function openThread(conversationId, name, meta = {}) {
    currentThread = {
      id: conversationId,
      name,
      isGroup: !!meta.isGroup,
      peerId: meta.peerId || null,
      memberIds: meta.memberIds || []
    };
    oldestMessageCursor = null;
    hasMoreOlderMessages = true;
    isLoadingOlderMessages = false;
    threadLinkedOrder = null;
    renderOrderChip("thread");
    clearStagedFile();
    showChatSubview("thread");
    const msgsEl = document.getElementById("chatThreadMessages");
    if (msgsEl) {
      msgsEl.setAttribute("aria-busy", "true");
      msgsEl.innerHTML = '<div class="chat-empty-state chat-loading-state">Loading messages…</div>';
    }
    document.getElementById("chatHeaderAvatar").textContent = initials(name);
    document.getElementById("chatThreadName").textContent = name;

    const assignBtn = document.getElementById("chatAssignBtn");
    if (assignBtn) assignBtn.hidden = currentThread.isGroup;
    const participantsToggle = document.getElementById("chatParticipantsToggle");
    if (participantsToggle) participantsToggle.hidden = !currentThread.isGroup;
    const participantsPanel = document.getElementById("chatParticipantsPanel");
    if (participantsPanel) participantsPanel.hidden = true;
    if (currentThread.isGroup) renderParticipantPanel();

    await loadThreadMessages();
    document.getElementById("chatMessageInput").focus();
    // Opening marks the thread read, which changes the unread counts.
    loadConversations();
  }

  async function renderParticipantPanel() {
    const panel = document.getElementById("chatParticipantsPanel");
    if (!panel || !currentThread || !currentThread.isGroup) return;
    const conversationId = currentThread.id;

    try {
      const res = await window.PremiumUX.apiJson(`/api/chat/conversations/${conversationId}/members`);
      // The thread may have changed while this request was in flight.
      if (!currentThread || currentThread.id !== conversationId) return;

      const members = res.data || [];
      const isAdmin = members.some((m) => m.userId === currentUser.id && m.role === "admin");

      panel.innerHTML = members
        .map(
          (m) => `
<div class="chat-participant-row" data-user-id="${m.userId}">
  <span class="chat-avatar chat-avatar-sm">${initials(m.employeeName)}</span>
  <span class="chat-participant-name">${escapeHtml(m.employeeName || "Unknown")}${
            m.role === "admin" ? " · admin" : ""
          }</span>
  ${
    isAdmin && m.userId !== currentUser.id
      ? '<button type="button" class="chat-participant-remove" aria-label="Remove member" title="Remove member">×</button>'
      : ""
  }
</div>
        `
        )
        .join("");

      panel.querySelectorAll(".chat-participant-remove").forEach((btn) => {
        btn.addEventListener("click", async () => {
          const row = btn.closest(".chat-participant-row");
          const targetUserId = row.dataset.userId;
          try {
            await window.PremiumUX.apiJson(
              `/api/chat/conversations/${conversationId}/members/${targetUserId}`,
              { method: "DELETE" }
            );
            renderParticipantPanel();
          } catch (err) {
            window.PremiumUX.toast("Could not remove member", "error");
          }
        });
      });
    } catch (err) {
      panel.innerHTML = '<div class="chat-empty-state">Could not load participants</div>';
    }
  }

  async function loadThreadMessages() {
    const conversationId = currentThread && currentThread.id;
    if (!conversationId) return;
    const requestVersion = ++threadLoadVersion;
    try {
      const res = await window.PremiumUX.apiJson(
        `/api/chat/threads/${conversationId}?limit=${THREAD_PAGE_SIZE}`
      );
      const messages = res.data || [];
      const msgsEl = document.getElementById("chatThreadMessages");
      // A different thread may have been opened while this request was in
      // flight. Never let the older response paint over the active thread.
      if (requestVersion !== threadLoadVersion || !currentThread || currentThread.id !== conversationId) return;
      msgsEl.setAttribute("aria-busy", "false");
      // A full page back means there may be more; a short page means we've
      // already hit the start of the thread.
      hasMoreOlderMessages = messages.length === THREAD_PAGE_SIZE;
      oldestMessageCursor = messages.length ? messages[0].created_at : null;
      wireThreadScroll(msgsEl);

      if (!messages.length) {
        msgsEl.innerHTML = '<div class="chat-empty-state">No messages yet</div>';
        return;
      }
      msgsEl.innerHTML = messages
        .map((msg) => renderMessage(msg))
        .join("");
      wireTaskCheckboxes(msgsEl);
      wireTaskAcknowledgements(msgsEl);
      msgsEl.scrollTop = msgsEl.scrollHeight;

      await markCurrentConversationRead(conversationId);
    } catch (err) {
      if (requestVersion !== threadLoadVersion || !currentThread || currentThread.id !== conversationId) return;
      const msgsEl = document.getElementById("chatThreadMessages");
      if (msgsEl) {
        msgsEl.setAttribute("aria-busy", "false");
        msgsEl.innerHTML = '<div class="chat-empty-state">Could not load messages</div>';
      }
      console.error("[chat] loadThreadMessages error:", err);
    }
  }

  // Fetches one older page using the oldest currently-rendered message's
  // timestamp as the `before` cursor, prepends it, and restores the reader's
  // scroll position so the prepend doesn't yank the view.
  async function loadOlderMessages() {
    if (isLoadingOlderMessages || !hasMoreOlderMessages || !currentThread || !oldestMessageCursor) return;
    isLoadingOlderMessages = true;
    const conversationId = currentThread.id;
    const before = oldestMessageCursor;
    const msgsEl = document.getElementById("chatThreadMessages");
    const prevScrollHeight = msgsEl.scrollHeight;
    const prevScrollTop = msgsEl.scrollTop;
    try {
      const res = await window.PremiumUX.apiJson(
        `/api/chat/threads/${conversationId}?limit=${THREAD_PAGE_SIZE}&before=${encodeURIComponent(before)}`
      );
      const messages = res.data || [];
      if (!currentThread || currentThread.id !== conversationId || oldestMessageCursor !== before) return;
      hasMoreOlderMessages = messages.length === THREAD_PAGE_SIZE;
      if (messages.length) {
        oldestMessageCursor = messages[0].created_at;
        msgsEl.insertAdjacentHTML("afterbegin", messages.map((msg) => renderMessage(msg)).join(""));
        wireTaskCheckboxes(msgsEl);
        msgsEl.scrollTop = prevScrollTop + (msgsEl.scrollHeight - prevScrollHeight);
      }
    } catch (err) {
      console.error("[chat] loadOlderMessages error:", err);
    } finally {
      isLoadingOlderMessages = false;
    }
  }

  // Wired once per DOM node (chatThreadMessages is reused across thread
  // switches - only its innerHTML changes), not once per openThread() call.
  function wireThreadScroll(msgsEl) {
    if (!msgsEl || msgsEl.dataset.scrollWired) return;
    msgsEl.dataset.scrollWired = "1";
    msgsEl.addEventListener("scroll", () => {
      if (msgsEl.scrollTop < 80) loadOlderMessages();
    });
  }

  function renderMessage(msg) {
    const isOwn = msg.sender_id === currentUser.id;
    const time = formatChatTime(msg.created_at);
    const body = escapeHtml(msg.body);

    if (msg.kind === "task") {
      // Tasks are 1:1-only, so this only ever renders in a direct thread -
      // msg.recipient_id is always a real person here, never null.
      const isDone = msg.task_status === "done";
      // Only the person the task was assigned to can tick it off.
      const canMarkDone = !isOwn && !isDone;
      // A file task may have no caption, so there's no quoted text to show.
      const what = body ? `"${body}"` : taskFileLabel(msg.attachment_type).noun;
      const heading = isOwn
        ? `You assigned ${what} to ${escapeHtml(peerName(msg.recipient_id))}`
        : `${escapeHtml(peerName(msg.sender_id))} assigned you ${what}`;
      return `
<div class="chat-message task${isDone ? " done" : ""}">
  <label class="chat-task-check">
    <input type="checkbox" data-task-id="${msg.id}" ${isDone ? "checked" : ""} ${canMarkDone ? "" : "disabled"}>
    <span>${heading}</span>
  </label>
  ${renderAttachment(msg)}
  ${renderTaskOrder(msg)}
  ${isDone && msg.completion_note ? `<div class="chat-task-completion">${escapeHtml(msg.completion_note)}</div>` : ""}
  ${isOwn && isDone && msg.sender_id !== msg.recipient_id ? `<button type="button" class="chat-task-acknowledge" data-task-id="${msg.id}">Acknowledge</button>` : ""}
  <div class="chat-task-meta">
    <span class="chat-status-pill ${isDone ? "done" : "open"}">${isDone ? "Done" : "Open"}</span>
    <span class="chat-message-time">${time}</span>
  </div>
</div>
      `;
    }

    const senderLabel =
      !isOwn && currentThread && currentThread.isGroup
        ? `<div class="chat-message-sender">${escapeHtml(peerName(msg.sender_id))}</div>`
        : "";

    const attachmentHtml = renderAttachment(msg);
    const bodyHtml = msg.body ? `<div>${linkifyText(body)}</div>` : "";

    return `
<div class="chat-message ${isOwn ? "own" : "other"}">
  ${senderLabel}
  ${attachmentHtml}
  ${bodyHtml}
  <div class="chat-message-time">${time}</div>
</div>
    `;
  }

  // Image types get an inline thumbnail; everything else (PDF/CSV) gets a
  // small file card. msg.attachment_url is the file's public Storage URL,
  // built server-side from attachment_path on every fetch/socket push.
  function renderAttachment(msg) {
    if (!msg.attachment_path && !msg.attachment_url) return "";
    if (!msg.attachment_url) {
      return '<div class="chat-attachment-file chat-attachment-file--expired">Attachment unavailable</div>';
    }

    const name = escapeHtml(msg.attachment_name || "Attachment");
    const size = msg.attachment_size ? `<span class="chat-attachment-file__size">${formatFileSize(msg.attachment_size)}</span>` : "";

    if (isImageAttachment(msg.attachment_type)) {
      return `
<a class="chat-attachment-image" href="${msg.attachment_url}" target="_blank" rel="noopener noreferrer">
  <img src="${msg.attachment_url}" alt="${name}" loading="lazy" decoding="async">
</a>
      `;
    }

    return `
<a class="chat-attachment-file" href="${msg.attachment_url}" target="_blank" rel="noopener noreferrer">
  <svg width="40" height="40" viewBox="0 0 24 24" fill="none" aria-hidden="true">
    <path d="M6 3.5h8l5 5V19a1.5 1.5 0 0 1-1.5 1.5h-11A1.5 1.5 0 0 1 5 19V5a1.5 1.5 0 0 1 1.5-1.5Z" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round"/>
    <path d="M14 3.5V8a1 1 0 0 0 1 1h4.5" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round"/>
  </svg>
  <span class="chat-attachment-file__info">
    <span class="chat-attachment-file__name">${name}</span>
    ${size}
  </span>
</a>
    `;
  }

  // conversationId is optional and cosmetic - it is what makes a task assigned
  // from an open 1:1 thread also render inline in that thread (getThreadMessages
  // filters strictly by conversation_id). A personal task passes none.
  async function createTask(recipientId, body, conversationId, linkedOrderId) {
    const payload = { recipientId, body, conversationId: conversationId || null, linkedOrderId: linkedOrderId || null };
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
    if (!currentThread) return;
    if (stagedFile) return sendAttachment();
    if (!body) return;

    setComposerBusy(true);
    try {
      const payload = { conversationId: currentThread.id, body };
      if (socket && socket.connected) {
        await new Promise((resolve, reject) => {
          socket.emit("message:send", payload, (res) => {
            if (res && res.success) resolve(res.data);
            else reject(new Error((res && res.error) || "Failed to send message"));
          });
        });
      } else {
        await window.PremiumUX.apiJson("/api/chat/messages", { method: "POST", body: JSON.stringify(payload) });
        await loadThreadMessages();
        await loadConversations();
      }
      input.value = "";
      input.style.height = "44px";
      threadLinkedOrder = null;
      renderOrderChip("thread");
    } catch (err) {
      window.PremiumUX.toast(err.message || "Error sending message", "error");
    } finally {
      setComposerBusy(false);
    }
  }

  // Multipart upload - deliberately bypasses PremiumUX.apiJson (which forces a
  // JSON Content-Type) and uses apiFetch directly so the browser sets the
  // multipart boundary itself. No socket path: multipart doesn't fit the
  // socket.io emit model, so this always goes through the REST route, which
  // mirrors the socket broadcast server-side (emitToConversation).
  async function sendAttachment() {
    const input = document.getElementById("chatMessageInput");
    const caption = input.value.trim();

    setComposerBusy(true);
    try {
      const file = await shrinkImageForUpload(stagedFile);
      const formData = new FormData();
      formData.append("conversationId", currentThread.id);
      formData.append("caption", caption);
      formData.append("file", file);

      const response = await window.apiFetch("/api/chat/messages/attachment", {
        method: "POST",
        body: formData
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok || data.success === false) {
        throw new Error(data.error || `Failed to send attachment (${response.status})`);
      }

      input.value = "";
      input.style.height = "44px";
      clearStagedFile();
      if (!(socket && socket.connected)) {
        await loadThreadMessages();
        await loadConversations();
      }
    } catch (err) {
      window.PremiumUX.toast(err.message || "Error sending attachment", "error");
    } finally {
      setComposerBusy(false);
    }
  }

  // Tasks stay 1:1-only, so this needs the actual person (currentThread.peerId),
  // not the conversation id - the Assign Task button is hidden entirely for
  // group threads (see openThread), so currentThread.peerId is always set
  // whenever this can be reached.
  async function assignFromThread() {
    const input = document.getElementById("chatMessageInput");
    const body = input.value.trim();
    if (!currentThread || !currentThread.peerId) return;
    if (stagedFile && isTaskAttachment(stagedFile.type)) return assignAttachmentTask();
    if (!body) return;

    setComposerBusy(true);
    try {
      const linkedOrderId = await resolveTaskOrder(body, threadLinkedOrder);
      await createTask(currentThread.peerId, body, currentThread.id, linkedOrderId);
      input.value = "";
      input.style.height = "44px";
      threadLinkedOrder = null;
      renderOrderChip("thread");
      if (!(socket && socket.connected)) {
        await loadThreadMessages();
        await loadConversations();
      }
    } catch (err) {
      window.PremiumUX.toast("Error assigning task", "error");
    } finally {
      setComposerBusy(false);
    }
  }

  // The staged image or PDF becomes the task; whatever is typed becomes its
  // text and may be empty. Multipart, so REST-only like sendAttachment - the route does
  // the task:new fan-out to both people itself.
  async function assignAttachmentTask() {
    const input = document.getElementById("chatMessageInput");
    const caption = input.value.trim();

    setComposerBusy(true);
    try {
      const file = await shrinkImageForUpload(stagedFile);
      const formData = new FormData();
      formData.append("recipientId", currentThread.peerId);
      formData.append("conversationId", currentThread.id);
      formData.append("caption", caption);
      const linkedOrderId = await resolveTaskOrder(caption, threadLinkedOrder);
      if (linkedOrderId) formData.append("linkedOrderId", linkedOrderId);
      formData.append("file", file);

      const response = await window.apiFetch("/api/chat/tasks/attachment", {
        method: "POST",
        body: formData
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok || data.success === false) {
        throw new Error(data.error || `Failed to assign task (${response.status})`);
      }

      input.value = "";
      input.style.height = "44px";
      clearStagedFile();
      threadLinkedOrder = null;
      renderOrderChip("thread");
      // With the socket up, the route's task:new event already reloads this
      // thread and the Tasks list (socket.on("task:new")) - refreshing here too
      // would fetch both twice. Tasks don't touch the conversation list.
      if (!(socket && socket.connected)) {
        await loadThreadMessages();
        await renderTasksList();
      }
    } catch (err) {
      window.PremiumUX.toast(err.message || "Error assigning task", "error");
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
      const linkedOrderId = await resolveTaskOrder(body, personalLinkedOrder);
      await createTask(currentUser.id, body, null, linkedOrderId);
      personalLinkedOrder = null;
      renderOrderChip("personal");
      if (!(socket && socket.connected)) await renderTasksList();
    } catch (err) {
      window.PremiumUX.toast("Error saving task", "error");
    } finally {
      btn.disabled = false;
    }
  }

  async function renderTasksList() {
    const el = document.getElementById("chatTasksList");
    try {
      const assigned = await window.PremiumUX.apiJson(`/api/chat/tasks?scope=${encodeURIComponent(taskScope)}`);
      tasks = assigned.data || [];
      updateTasksBadge();

      if (!tasks.length) {
        el.innerHTML = '<div class="chat-empty-state">No tasks</div>';
        return;
      }
      el.innerHTML = tasks
        .map((task) => {
          const isPersonal = task.sender_id === task.recipient_id;
          const isDone = task.task_status === "done";
          const canMarkDone = !isDone && task.recipient_id === currentUser.id;
          const from = isPersonal ? "Personal" : (task.sender_id === currentUser.id ? `Assigned to: ${escapeHtml(peerName(task.recipient_id))}` : `From: ${escapeHtml(peerName(task.sender_id))}`);
          const time = formatChatTime(task.created_at);
          return `
<div class="chat-task-item">
  <div class="chat-task-item-from">${from}</div>
  <label class="chat-task-check">
    <input type="checkbox" data-task-id="${task.id}" ${isDone ? "checked disabled" : canMarkDone ? "" : "disabled"}>
    <span class="chat-task-item-body">${task.body ? escapeHtml(task.body) : taskFileLabel(task.attachment_type).row}</span>
  </label>
  ${renderAttachment(task)}
  ${renderTaskOrder(task)}
  ${isDone && task.completion_note ? `<div class="chat-task-completion">${escapeHtml(task.completion_note)}</div>` : ""}
  ${taskScope === "others" && isDone ? `<button type="button" class="chat-task-acknowledge" data-task-id="${task.id}">Acknowledge</button>` : ""}
  <div class="chat-task-meta">
    <span class="chat-status-pill ${isDone ? "done" : "open"}">${isDone ? "Done · review pending" : "Open"}</span>
    <span class="chat-message-time">${time}</span>
  </div>
</div>
          `;
        })
        .join("");
      wireTaskCheckboxes(el);
      wireTaskAcknowledgements(el);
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
    const completionNote = window.prompt("What was completed? (optional)", "");
    if (completionNote === null) { revertTaskCheckbox(); return; }
    try {
      if (socket && socket.connected) {
        // task:updated refreshes the thread and the list for both sides.
        socket.emit("task:complete", { taskId, completionNote: completionNote.trim() || null }, (res) => {
          if (!res || !res.success) {
            reportTaskDoneFailure(res && res.error);
            revertTaskCheckbox();
          }
        });
      } else {
        await window.PremiumUX.apiJson(`/api/chat/tasks/${taskId}/complete`, { method: "PATCH", body: JSON.stringify({ completionNote: completionNote.trim() || null }) });
        if (currentThread) await loadThreadMessages();
        renderTasksList();
      }
    } catch (err) {
      reportTaskDoneFailure(err && err.message);
      revertTaskCheckbox();
    }
  }

  async function acknowledgeTask(taskId) {
    try {
      if (socket && socket.connected) {
        await new Promise((resolve, reject) => socket.emit("task:acknowledge", { taskId }, (res) => res && res.success ? resolve(res.data) : reject(new Error((res && res.error) || "Could not acknowledge task"))));
      } else {
        await window.PremiumUX.apiJson(`/api/chat/tasks/${taskId}/acknowledge`, { method: "POST" });
      }
      await renderTasksList();
      if (currentThread) await loadThreadMessages();
    } catch (err) { window.PremiumUX.toast(err.message || "Could not acknowledge task", "error"); }
  }

  function loadSocketClient() {
    if (typeof io === "function") return Promise.resolve(true);
    if (socketClientPromise) return socketClientPromise;
    socketClientPromise = new Promise((resolve) => {
      const script = document.createElement("script");
      script.src = "/socket.io/socket.io.js";
      script.async = true;
      script.onload = () => resolve(typeof io === "function");
      script.onerror = () => resolve(false);
      document.head.appendChild(script);
    });
    return socketClientPromise;
  }

  async function connectSocket() {
    if (socket) return;

    const loaded = await loadSocketClient();
    if (!loaded) {
      console.warn("[chat] socket.io client unavailable - realtime chat disabled");
      return;
    }

    // /socket.io/socket.io.js is served by the socket.io server, which only
    // exists on a long-running host. Bail out quietly rather than throwing.
    socket = io({ withCredentials: true });

    socket.on("connect", () => {
      console.log("[chat] Socket connected");
      // unread:sync/message:new take over keeping the badge live from here.
      stopUnreadPolling();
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
      // Fall back to polling so the badge doesn't go stale until reconnect.
      startUnreadPolling();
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
      const isOwn = msg.sender_id === currentUser.id;
      const conversationId = msg.conversation_id;
      const isThreadOpen = currentThread && currentThread.id === conversationId;

      if (isThreadOpen) {
        const msgsEl = document.getElementById("chatThreadMessages");
        msgsEl.insertAdjacentHTML("beforeend", renderMessage(msg));
        wireTaskCheckboxes(msgsEl);
        wireTaskAcknowledgements(msgsEl);
        msgsEl.scrollTop = msgsEl.scrollHeight;
        // Receiving while the thread is visible should clear the watermark,
        // including when this message arrived after the initial thread load.
        markCurrentConversationRead(conversationId);
      }
      applyMessageToLocalState(msg);

      if (!isOwn) {
        // The socket only ever delivers this into rooms the viewer is a member
        // of, so any non-own message here is by definition incoming. The
        // conversations list may not have this conversation cached yet (its
        // own fetch above is still in flight) - for a DM that doesn't matter,
        // since the sender IS the peer; only the isGroup/title lookup needs
        // the cache, and falls back to treating it as a DM if that cache miss.
        const convo = conversations.find((c) => c.id === conversationId);
        const senderName = peerName(msg.sender_id);
        const isGroup = convo ? convo.isGroup : false;
        const displayName = isGroup ? convo.title : senderName;
        announce({
          id: msg.id,
          title: isGroup ? `${senderName} in ${convo.title}` : senderName,
          body: msg.body,
          iconName: senderName,
          tag: "chat-msg-" + conversationId,
          conversationId,
          threadName: displayName,
          isGroup,
          peerId: isGroup ? null : msg.sender_id,
          memberIds: convo ? convo.memberIds : isGroup ? null : [currentUser.id, msg.sender_id],
          name: displayName,
          preview: isGroup ? `${senderName}: ${msg.body}` : msg.body,
          suppressWhenThreadOpen: true
        });
      }
    });

    socket.on("task:new", (task) => {
      // Refresh an open thread for either side, so the assigner sees it too.
      // Tasks are 1:1-only, so this compares against the thread's peerId, not
      // its conversation id.
      if (
        currentThread &&
        !currentThread.isGroup &&
        (task.sender_id === currentThread.peerId || task.recipient_id === currentThread.peerId)
      ) {
        loadThreadMessages();
      }
      // Only the assignee's task list changes. The sender still gets the
      // thread refresh above, but fetching their unchanged Tasks tab is wasted.
      if (task.recipient_id === currentUser.id) renderTasksList();

      if (task.recipient_id === currentUser.id && task.sender_id !== currentUser.id) {
        loadUnreadCounts();
        const sender = peerName(task.sender_id);
        // A file task can arrive with no text at all.
        const text = task.body || taskFileLabel(task.attachment_type).note;
        announce({
          id: task.id,
          title: "Task from " + sender,
          body: text,
          iconName: sender,
          tag: "chat-task-" + task.sender_id,
          conversationId: null,
          isTask: true,
          name: sender,
          preview: text
        });
      }
    });

    socket.on("task:updated", (task) => {
      // The assigner's open thread is with the recipient, so match either side -
      // matching only the sender never fires for the person who assigned it.
      if (
        currentThread &&
        !currentThread.isGroup &&
        (task.sender_id === currentThread.peerId || task.recipient_id === currentThread.peerId)
      ) {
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

      const convo = conversations.find((c) => !c.isGroup && c.peerId === data.userId);
      if (convo) convo.online = data.online;

      if (emp || convo) {
        renderDirectory(document.getElementById("chatPickerSearch")?.value || "");
        renderGroupMemberList(document.getElementById("chatGroupMemberSearch")?.value || "");
        renderConversations();
      }
    });
  }

  document.addEventListener("DOMContentLoaded", init);
})(window);
