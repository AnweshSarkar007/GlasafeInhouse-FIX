// Behaviour test for the chat notification path in frontend/js/chat.js using
// jsdom (no browser, no network, no DB). Covers the focused/unfocused split,
// cross-tab de-duplication, notification shape, the in-page popup, and the
// permission affordances.
//
// jsdom has no Notification API and does not track real window focus, so both
// are stubbed: document.hidden and document.hasFocus() are the only inputs the
// code reads, and the stub records every notification it is asked to raise.
//
// This harness is client-only. It exercises chat.js exactly as a browser
// would - it does not boot a real socket.io server, so conversation-room
// auto-join (backend/services/socket.js's joinUserToTheirConversations) and
// server-side broadcast fan-out (emitToConversation) are not covered here;
// those are verified manually against a running instance during rollout.
const fs = require("fs");
const path = require("path");
const { JSDOM } = require("jsdom");

const frontendDir = path.join(__dirname, "..", "..", "frontend");
const premiumUxJs = fs.readFileSync(path.join(frontendDir, "js", "premium-ux.js"), "utf8");
const chatJs = fs.readFileSync(path.join(frontendDir, "js", "chat.js"), "utf8");

let pass = 0, fail = 0;
function check(name, cond, detail) {
  if (cond) { pass++; console.log(`  PASS  ${name}`); }
  else { fail++; console.log(`  FAIL  ${name}${detail !== undefined ? ` -> ${detail}` : ""}`); }
}
const delay = (ms) => new Promise((r) => setTimeout(r, ms));
async function waitFor(fn, timeout = 2000) {
  const start = Date.now();
  while (Date.now() - start < timeout) { if (fn()) return true; await delay(10); }
  return false;
}

const ME = "11111111-1111-1111-1111-111111111111";
const PEER = "22222222-2222-2222-2222-222222222222";
const THIRD = "44444444-4444-4444-4444-444444444444";
// The 1:1 conversation between ME and PEER - chat.js addresses everything by
// conversation id now, never a bare peer id.
const DM_CONVO = "33333333-3333-3333-3333-333333333333";
const GROUP_CONVO = "55555555-5555-5555-5555-555555555555";

const DIRECTORY = [
  { id: ME, employee_name: "Own User", designation: "Ops", online: true },
  { id: PEER, employee_name: "Anshul Choukany", designation: "CS", online: true },
  { id: THIRD, employee_name: "Priya Nair", designation: "Ops", online: false }
];

function peerNameFor(id) {
  const emp = DIRECTORY.find((e) => e.id === id);
  return emp ? emp.employee_name : "Unknown";
}

const CONVERSATIONS = [
  {
    id: DM_CONVO,
    isGroup: false,
    title: null,
    peerId: PEER,
    memberIds: [ME, PEER],
    employee_name: "Anshul Choukany",
    designation: "CS",
    online: true,
    lastMessage: "",
    lastMessageAt: "2026-09-09T09:00:00",
    lastMessageSenderId: PEER,
    unread: 0
  }
];

// The nav account div is the only page structure chat.js needs - it mounts the
// whole widget into it itself.
const PAGE = `<!DOCTYPE html><html><body>
  <nav class="app-nav"><div class="app-nav__account"></div></nav>
</body></html>`;

// A shared object standing in for localStorage across "tabs": the real thing is
// per-origin, not per-document, which is exactly what the dedup relies on.
function makeSharedStorage() {
  const data = new Map();
  return {
    getItem: (k) => (data.has(k) ? data.get(k) : null),
    setItem: (k, v) => data.set(k, String(v)),
    removeItem: (k) => data.delete(k),
    clear: () => data.clear()
  };
}

// Builds one "tab": a jsdom document with chat.js booted against a fake socket.
async function buildTab(opts = {}) {
  const storage = opts.storage || makeSharedStorage();
  const dom = new JSDOM(PAGE, { runScripts: "outside-only", url: "http://localhost:5000/work.html" });
  const win = dom.window;

  const notifications = [];
  const handlers = {};
  const emitted = [];

  // --- Notification stub -----------------------------------------------------
  function FakeNotification(title, options) {
    this.title = title;
    this.options = options || {};
    this.onclick = null;
    this.closed = false;
    this.close = () => { this.closed = true; };
    notifications.push(this);
  }
  FakeNotification.permission = opts.permission || "granted";
  FakeNotification.requestPermission = () => Promise.resolve(FakeNotification.permission);
  win.Notification = FakeNotification;

  Object.defineProperty(win, "localStorage", { value: storage, configurable: true });

  // jsdom reports hasFocus() true and hidden false; drive both explicitly.
  let focused = opts.focused !== undefined ? opts.focused : true;
  let hidden = opts.hidden !== undefined ? opts.hidden : false;
  win.document.hasFocus = () => focused;
  Object.defineProperty(win.document, "hidden", { get: () => hidden, configurable: true });

  // canvas is not implemented in bare jsdom - avatarIcon() catches the throw and
  // falls back to an empty icon, which is the behaviour being relied on.
  win.HTMLCanvasElement.prototype.getContext = () => { throw new Error("no canvas in jsdom"); };

  // --- socket.io stub --------------------------------------------------------
  win.io = () => ({
    connected: true,
    on: (event, fn) => { handlers[event] = fn; },
    emit: (event, payload, cb) => {
      emitted.push({ event, payload });
      if (cb) cb({ success: true, data: {} });
    }
  });

  // --- API stub --------------------------------------------------------------
  // A per-tab copy: creating a group below mutates this so the next
  // /api/chat/conversations fetch (loadConversations(), called right after
  // create) sees it - real callers rely on exactly that round trip to learn
  // the new conversation's isGroup/title for later notifications.
  const conversationsForTab = CONVERSATIONS.slice();
  const routes = {
    // Real GET /api/chat/directory excludes the caller - match that here so
    // the group modal's candidate count means what it says.
    "/api/chat/directory": { success: true, data: DIRECTORY.filter((e) => e.id !== ME) },
    "/api/chat/unread-count": { success: true, totalUnread: 0, byConversation: {} },
    "/api/chat/tasks?scope=assigned-to-me": { success: true, data: [] },
    ...(opts.routes || {})
  };

  win.eval(premiumUxJs);
  // Multipart sends (attachments, image tasks) bypass apiJson and go through
  // apiFetch directly - stub it too so they never reach a real network.
  const apiFetchCalls = [];
  win.apiFetch = (url, options) => {
    apiFetchCalls.push({ url, options });
    return Promise.resolve({ ok: true, json: () => Promise.resolve({ success: true, data: {} }) });
  };
  win.PremiumUX.fetchCurrentUser = () => Promise.resolve({ id: ME, employeeName: "Own User" });
  win.PremiumUX.apiJson = (url, options) => {
    if (url === "/api/chat/conversations") {
      return Promise.resolve({ success: true, data: conversationsForTab });
    }
    // Get-or-create the DM: chat.js's directory-picker click posts here before
    // opening a thread, since a person is not a conversation id.
    if (url === "/api/chat/conversations/direct" && options && options.method === "POST") {
      return Promise.resolve({ success: true, data: { id: DM_CONVO, is_group: false } });
    }
    if (url === "/api/chat/conversations/group" && options && options.method === "POST") {
      const { title, memberIds } = JSON.parse(options.body);
      conversationsForTab.push({
        id: GROUP_CONVO,
        isGroup: true,
        title,
        memberIds: [ME, ...memberIds],
        members: memberIds.map((id) => ({ userId: id, employeeName: peerNameFor(id) })),
        lastMessage: "",
        lastMessageAt: new Date().toISOString(),
        lastMessageSenderId: ME,
        unread: 0
      });
      return Promise.resolve({ success: true, data: { id: GROUP_CONVO, is_group: true } });
    }
    if (url === `/api/chat/conversations/${GROUP_CONVO}/members`) {
      return Promise.resolve({
        success: true,
        data: [{ userId: ME, role: "admin", employeeName: "Own User" }]
      });
    }
    if (routes[url]) return Promise.resolve(routes[url]);
    return Promise.resolve({ success: true, data: [] });
  };
  const toasts = [];
  win.PremiumUX.toast = (msg, type) => toasts.push({ msg, type });

  win.eval(chatJs);
  win.document.dispatchEvent(new win.Event("DOMContentLoaded"));
  await waitFor(() => win.document.getElementById("chatToggle"));

  // chat.js now defers the socket connection to first panel-open (lazy load) -
  // open then close once here so the rest of this harness sees the same
  // "socket already live, panel closed" state it relied on when init()
  // connected eagerly. Tests that want the panel open still toggle it
  // themselves afterwards, starting from this same closed baseline.
  win.document.getElementById("chatToggle").click();
  await waitFor(() => handlers["message:new"]);
  // loadConversations()/loadDirectory() fire on that same open but are not
  // awaited by the click handler (real usage doesn't need them to be) - give
  // their mocked-fetch promises a tick to resolve before tests read `directory`
  // indirectly through peerName()-driven notification text.
  await delay(20);
  win.document.getElementById("chatToggle").click();

  return {
    dom,
    win,
    doc: win.document,
    notifications,
    toasts,
    emitted,
    apiFetchCalls,
    storage,
    fire: (event, payload) => handlers[event] && handlers[event](payload),
    setFocus: (isFocused, isHidden) => { focused = isFocused; hidden = isHidden !== undefined ? isHidden : !isFocused; },
    Notification: FakeNotification
  };
}

function incomingMessage(overrides = {}) {
  return {
    id: "msg-1",
    sender_id: PEER,
    recipient_id: null,
    conversation_id: DM_CONVO,
    kind: "message",
    body: "Order 52055 needs a reattempt today",
    created_at: "2026-09-09T10:00:00",
    ...overrides
  };
}

async function run() {
  console.log("\n=== chat notification harness (jsdom, no network/DB) ===");

  // ===== Unfocused window =====
  console.log("\n[UNFOCUSED] OS notification fires and is shaped like a chat message");
  {
    const t = await buildTab();
    t.setFocus(false, false); // visible but not focused - the case that was broken
    t.fire("message:new", incomingMessage());
    await delay(30);

    check("one OS notification raised", t.notifications.length === 1, t.notifications.length);
    const n = t.notifications[0];
    check("title is the sender name", n && n.title === "Anshul Choukany", n && n.title);
    check("body is the raw message text", n && n.options.body === "Order 52055 needs a reattempt today", n && n.options.body);
    check("tag is per-conversation", n && n.options.tag === "chat-msg-" + DM_CONVO, n && n.options.tag);
    check("renotify set so replacements re-alert", n && n.options.renotify === true);
    check("no in-page popup while unfocused", t.doc.querySelectorAll(".chat-toast").length === 0);

    // Clicking must land the user in that conversation.
    n.onclick();
    await delay(30);
    check("click opens the chat panel", t.doc.querySelector(".chat-widget").classList.contains("open"));
    check("click opens the sender's thread", t.doc.getElementById("chatThreadName").textContent === "Anshul Choukany",
      t.doc.getElementById("chatThreadName").textContent);
    check("click closes the notification", n.closed === true);
    t.win.close();
  }

  console.log("\n[HIDDEN] a backgrounded/minimised tab still notifies");
  {
    const t = await buildTab();
    t.setFocus(false, true);
    t.fire("message:new", incomingMessage());
    await delay(30);
    check("OS notification raised when document.hidden", t.notifications.length === 1, t.notifications.length);
    t.win.close();
  }

  console.log("\n[UNFOCUSED + THREAD OPEN] still notifies - the user cannot see the screen");
  {
    const t = await buildTab();
    t.doc.getElementById("chatToggle").click();
    await delay(30);
    t.fire("message:new", incomingMessage());   // focused: popup only
    const before = t.notifications.length;
    t.setFocus(false, false);
    t.fire("message:new", incomingMessage({ id: "msg-2" }));
    await delay(30);
    check("notification fires even with the panel open", t.notifications.length === before + 1);
    t.win.close();
  }

  // ===== Focused window =====
  console.log("\n[FOCUSED] rich in-page popup instead of an OS notification");
  {
    const t = await buildTab();
    t.fire("message:new", incomingMessage());
    await delay(30);

    check("no OS notification while focused", t.notifications.length === 0, t.notifications.length);
    const toast = t.doc.querySelector(".chat-toast");
    check("in-page popup rendered", !!toast);
    check("popup shows the sender name", toast && toast.querySelector(".chat-toast__name").textContent === "Anshul Choukany");
    check("popup shows the message preview", toast && /reattempt today/.test(toast.querySelector(".chat-toast__preview").textContent));
    check("popup shows sender initials", toast && toast.querySelector(".chat-toast__avatar").textContent === "AC",
      toast && toast.querySelector(".chat-toast__avatar").textContent);
    check("popup lands in the shared PremiumUX stack", !!t.doc.querySelector(".ux-toast-stack .chat-toast"));

    toast.click();
    await delay(30);
    check("popup click opens the sender's thread", t.doc.getElementById("chatThreadName").textContent === "Anshul Choukany");
    t.win.close();
  }

  console.log("\n[FOCUSED + THREAD OPEN] neither surface fires");
  {
    const t = await buildTab();
    t.doc.getElementById("chatToggle").click();
    await delay(30);
    // Open the peer's thread the way a user would.
    t.win.eval("document.querySelector('.chat-widget')");
    t.fire("presence:update", { userId: PEER, online: true });
    await delay(20);

    // openThread is internal; drive it through the compose picker instead.
    t.doc.getElementById("chatComposeBtn").click();
    await delay(20);
    const row = t.doc.querySelector(`.chat-directory-item[data-user-id="${PEER}"]`);
    row.click();
    await waitFor(() => t.doc.getElementById("chatThreadName").textContent === "Anshul Choukany");

    const notesBefore = t.notifications.length;
    const toastsBefore = t.doc.querySelectorAll(".chat-toast").length;
    t.fire("message:new", incomingMessage({ id: "msg-3" }));
    await delay(30);
    check("no OS notification", t.notifications.length === notesBefore);
    check("no in-page popup", t.doc.querySelectorAll(".chat-toast").length === toastsBefore);
    t.win.close();
  }

  // ===== Panel resize =====
  // jsdom has no PointerEvent constructor and no real PointerEvent instances;
  // chat.js's handlers only read clientX/clientY/button off the event, so a
  // MouseEvent under those names exercises the same code path.
  function firePointer(win, doc, type, x, y) {
    doc.dispatchEvent(new win.MouseEvent(type, {
      bubbles: true,
      cancelable: true,
      clientX: x,
      clientY: y
    }));
  }

  function pointerDownOn(win, handle, x, y, button) {
    handle.dispatchEvent(new win.MouseEvent("pointerdown", {
      bubbles: true,
      cancelable: true,
      clientX: x,
      clientY: y,
      button: button === undefined ? 0 : button
    }));
  }

  // A tiny stored size (with the min clamps applied) must apply on the next
  // open and must never leak into any other key.
  console.log("\n[RESIZE] stored size applies on next open");
  {
    const t = await buildTab();
    const panel = t.doc.getElementById("chatPanel");
    t.storage.setItem("glasafe-chat-panel-size", JSON.stringify({ w: 500, h: 700 }));
    t.doc.getElementById("chatToggle").click();
    await delay(20);
    check("stored width applied to the panel", panel.style.getPropertyValue("--chat-panel-w") === "500px",
      panel.style.getPropertyValue("--chat-panel-w"));
    // jsdom's viewport is 1024x768, so the height ceiling is 768 - 110 = 658:
    // a stored 700 must come back clamped to it.
    check("stored height applied (clamped to the viewport ceiling)",
      panel.style.getPropertyValue("--chat-panel-h") === "658px",
      panel.style.getPropertyValue("--chat-panel-h"));
    check("resize handles exist (left/bottom/corner)", panel.querySelectorAll(".chat-resize-handle").length === 3,
      panel.querySelectorAll(".chat-resize-handle").length);
    check("other storage keys untouched", t.storage.getItem("glasafe-chat-notified") === null,
      t.storage.getItem("glasafe-chat-notified"));
    t.win.close();
  }

  // Dragging the left handle right→left widens the panel leftward (its right
  // edge is anchored under the Chat button); the bottom handle grows downward.
  console.log("\n[RESIZE] dragging the left and bottom edges resizes and persists");
  {
    const t = await buildTab();
    const doc = t.doc;
    const panel = doc.getElementById("chatPanel");
    doc.getElementById("chatToggle").click();
    await delay(20);

    // Baseline size (stored by the previous test in the real app; set directly
    // here so the deltas are exact regardless of test order). Re-open through
    // the toggle - the only element with an open handler - so the stored size
    // is re-applied to the inline vars before the drag starts. The toggle is a
    // toggle: the panel is open here, so it takes a close click then an open
    // click. A single click only closes it, leaving the drag to start from
    // chat.js's 768x1080 fallback instead of this baseline.
    t.storage.setItem("glasafe-chat-panel-size", JSON.stringify({ w: 384, h: 540 }));
    doc.getElementById("chatToggle").click();
    doc.getElementById("chatToggle").click();
    await delay(10);
    pointerDownOn(t.win, panel.querySelector(".chat-resize-handle--left"), 500, 100);
    firePointer(t.win, doc, "pointermove", 420, 130);
    firePointer(t.win, doc, "pointerup", 0, 0);
    await delay(10);
    check("left-edge drag widens the panel", panel.style.getPropertyValue("--chat-panel-w") === "464px",
      panel.style.getPropertyValue("--chat-panel-w"));
    check("left-edge drag does not change the height", panel.style.getPropertyValue("--chat-panel-h") === "540px",
      panel.style.getPropertyValue("--chat-panel-h"));
    check("dragged size persisted", t.storage.getItem("glasafe-chat-panel-size") === JSON.stringify({ w: 464, h: 540 }),
      t.storage.getItem("glasafe-chat-panel-size"));

    pointerDownOn(t.win, panel.querySelector(".chat-resize-handle--bottom"), 100, 500);
    firePointer(t.win, doc, "pointermove", 130, 620);
    firePointer(t.win, doc, "pointerup", 0, 0);
    await delay(10);
    // 540 + 120 = 660, clamped to the 658px viewport ceiling (1024x768 jsdom).
    check("bottom-edge drag grows the panel taller", panel.style.getPropertyValue("--chat-panel-h") === "658px",
      panel.style.getPropertyValue("--chat-panel-h"));
    check("bottom-edge drag does not change the width", panel.style.getPropertyValue("--chat-panel-w") === "464px",
      panel.style.getPropertyValue("--chat-panel-w"));

    // Corner drag right+up shrinks both axes (left edge follows right, bottom
    // edge follows up). Baseline after the bottom drag above is 464x658.
    pointerDownOn(t.win, panel.querySelector(".chat-resize-handle--corner"), 500, 500);
    firePointer(t.win, doc, "pointermove", 560, 440);
    firePointer(t.win, doc, "pointerup", 0, 0);
    await delay(10);
    check("corner drag resizes both axes", panel.style.getPropertyValue("--chat-panel-w") === "404px" &&
      panel.style.getPropertyValue("--chat-panel-h") === "598px",
      panel.style.getPropertyValue("--chat-panel-w") + " x " + panel.style.getPropertyValue("--chat-panel-h"));

    check("resizing flag cleared after pointerup", panel.classList.contains("chat-panel--resizing") === false);
    check("cursor class cleared after pointerup", doc.body.classList.contains("chat-resizing-ew") === false &&
      doc.body.classList.contains("chat-resizing-ns") === false &&
      doc.body.classList.contains("chat-resizing-nwse") === false);
    t.win.close();
  }

  // A right/middle-button press must not start a drag, a moved pointer must
  // never push the panel past its clamps, and a corrupt stored value must be
  // ignored rather than applied or thrown on.
  console.log("\n[RESIZE] right-click no-op, min/max clamps, corrupt storage ignored");
  {
    const t = await buildTab();
    const doc = t.doc;
    const panel = doc.getElementById("chatPanel");
    doc.getElementById("chatToggle").click();
    await delay(20);

    pointerDownOn(t.win, panel.querySelector(".chat-resize-handle--left"), 500, 100, 2);
    firePointer(t.win, doc, "pointermove", 300, 130);
    firePointer(t.win, doc, "pointerup", 0, 0);
    await delay(10);
    check("right-button press starts no drag", panel.style.getPropertyValue("--chat-panel-w") === "",
      panel.style.getPropertyValue("--chat-panel-w"));

    // Close then re-open (see the note in the previous block) so the stored
    // baseline is actually applied before dragging.
    t.storage.setItem("glasafe-chat-panel-size", JSON.stringify({ w: 384, h: 540 }));
    doc.getElementById("chatToggle").click();
    doc.getElementById("chatToggle").click();
    await delay(10);
    pointerDownOn(t.win, panel.querySelector(".chat-resize-handle--left"), 500, 100);
    // jsdom's viewport is 1024x768, so the ceilings are 920x914 - both clamps
    // below land on the fixed minimum/maximum, not a viewport edge.
    firePointer(t.win, doc, "pointermove", 5000, 130);   // far right: past the 320px minimum
    await delay(5);
    check("width clamped to the 320px minimum", panel.style.getPropertyValue("--chat-panel-w") === "320px",
      panel.style.getPropertyValue("--chat-panel-w"));
    firePointer(t.win, doc, "pointermove", -200, 130);   // far left: past the 920px maximum
    firePointer(t.win, doc, "pointerup", 0, 0);
    await delay(10);
    check("width clamped to the 920px maximum", panel.style.getPropertyValue("--chat-panel-w") === "920px",
      panel.style.getPropertyValue("--chat-panel-w"));
    check("clamped size persisted", t.storage.getItem("glasafe-chat-panel-size") === JSON.stringify({ w: 920, h: 540 }),
      t.storage.getItem("glasafe-chat-panel-size"));

    const corruptBefore = t.storage.getItem("glasafe-chat-panel-size");
    t.storage.setItem("glasafe-chat-panel-size", "{not json");
    doc.getElementById("chatToggle").click();
    await delay(10);
    check("corrupt stored size ignored, not fatal", t.storage.getItem("glasafe-chat-panel-size") === "{not json" &&
      doc.getElementById("chatPanel") !== null,
      t.storage.getItem("glasafe-chat-panel-size"));
    t.storage.setItem("glasafe-chat-panel-size", corruptBefore);
    t.win.close();
  }

  console.log("\n[OWN MESSAGE] the sender is never notified about themselves");
  {
    const t = await buildTab();
    t.setFocus(false, false);
    t.fire("message:new", incomingMessage({ id: "msg-4", sender_id: ME }));
    await delay(30);
    check("no notification for an outgoing message", t.notifications.length === 0, t.notifications.length);
    t.win.close();
  }

  // ===== Cross-tab de-duplication =====
  console.log("\n[TWO TABS] one message produces exactly one notification");
  {
    const storage = makeSharedStorage();
    const a = await buildTab({ storage });
    const b = await buildTab({ storage });
    a.setFocus(false, true);
    b.setFocus(false, true);

    const msg = incomingMessage({ id: "shared-msg-1" });
    a.fire("message:new", msg);
    b.fire("message:new", msg);
    await delay(30);

    const total = a.notifications.length + b.notifications.length;
    check("exactly one notification across both tabs", total === 1, total);

    // A genuinely new message must still get through.
    const next = incomingMessage({ id: "shared-msg-2", body: "second one" });
    a.fire("message:new", next);
    b.fire("message:new", next);
    await delay(30);
    const total2 = a.notifications.length + b.notifications.length;
    check("a second message still notifies once", total2 === 2, total2);
    a.win.close();
    b.win.close();
  }

  console.log("\n[CONSTRUCTOR THROWS] the claim is released so another tab can retry");
  {
    const storage = makeSharedStorage();
    const a = await buildTab({ storage });
    const b = await buildTab({ storage });
    a.setFocus(false, true);
    b.setFocus(false, true);

    // Make only the first tab fail to construct its notification.
    a.win.Notification = function () { throw new Error("platform refused"); };
    a.win.Notification.permission = "granted";
    a.win.Notification.requestPermission = () => Promise.resolve("granted");

    const msg = incomingMessage({ id: "throwing-msg" });
    a.fire("message:new", msg);
    await delay(30);
    check("failing tab raised nothing", a.notifications.length === 0, a.notifications.length);

    b.fire("message:new", msg);
    await delay(30);
    check("the other tab still notifies", b.notifications.length === 1, b.notifications.length);
    a.win.close();
    b.win.close();
  }

  // ===== Tasks =====
  console.log("\n[TASK] assigned tasks notify with the same shape");
  {
    const t = await buildTab();
    t.setFocus(false, true);
    t.fire("task:new", {
      id: "task-1", sender_id: PEER, recipient_id: ME, kind: "task",
      body: "Call the customer back", task_status: "open", created_at: "2026-09-09T10:00:00"
    });
    await delay(30);
    check("task raises a notification", t.notifications.length === 1, t.notifications.length);
    check("task title names the assigner", t.notifications[0] && t.notifications[0].title === "Task from Anshul Choukany",
      t.notifications[0] && t.notifications[0].title);
    check("task tag is distinct from the message tag",
      t.notifications[0] && t.notifications[0].options.tag === "chat-task-" + PEER);
    t.win.close();
  }

  // ===== Image tasks =====
  console.log("\n[IMAGE TASK] a staged image can be assigned as a task from a 1:1 thread");
  {
    const IMAGE_URL = "https://example.supabase.co/storage/v1/object/public/GlasafeOPS/chat-attachments/x/shot.png";
    const imageTask = {
      id: "img-task-1", sender_id: PEER, recipient_id: ME, conversation_id: DM_CONVO, kind: "task",
      body: "", task_status: "open", created_at: "2026-09-09T10:00:00",
      attachment_path: "chat-attachments/x/shot.png", attachment_name: "shot.png",
      attachment_type: "image/png", attachment_size: 2048, attachment_url: IMAGE_URL
    };
    const t = await buildTab({
      routes: {
        [`/api/chat/threads/${DM_CONVO}?limit=20`]: { success: true, data: [imageTask] },
        "/api/chat/tasks?scope=assigned-to-me": { success: true, data: [imageTask] }
      }
    });
    t.doc.getElementById("chatToggle").click();
    await delay(30);
    t.doc.getElementById("chatComposeBtn").click();
    await delay(20);
    t.doc.querySelector(`.chat-directory-item[data-user-id="${PEER}"]`).click();
    await waitFor(() => t.doc.getElementById("chatThreadName").textContent === "Anshul Choukany");
    await delay(20);

    // Rendering: an image task with no caption, in the thread and the Tasks tab.
    const bubble = t.doc.querySelector("#chatThreadMessages .chat-message.task");
    check("image task renders in the thread", !!bubble);
    check("thread bubble shows the image", !!(bubble && bubble.querySelector(`img[src="${IMAGE_URL}"]`)));
    check("caption-less heading says 'an image'",
      bubble && /assigned you an image/.test(bubble.textContent), bubble && bubble.textContent.trim());

    const assignBtn = t.doc.getElementById("chatAssignBtn");
    const attachInput = t.doc.getElementById("chatAttachInput");
    function stage(file) {
      Object.defineProperty(attachInput, "files", { value: [file], configurable: true });
      attachInput.dispatchEvent(new t.win.Event("change"));
    }

    stage(new t.win.File(["a,b"], "orders.csv", { type: "text/csv" }));
    check("Assign Task visible for a staged CSV", assignBtn.hidden === false);

    stage(new t.win.File(["%PDF"], "invoice.pdf", { type: "application/pdf" }));
    check("Assign Task visible for a staged PDF", assignBtn.hidden === false);

    stage(new t.win.File(["png"], "shot.png", { type: "image/png" }));
    check("Assign Task visible for a staged image", assignBtn.hidden === false);

    t.doc.getElementById("chatMessageInput").value = "Fix this label";
    assignBtn.click();
    await waitFor(() => t.apiFetchCalls.length > 0);
    await delay(20);
    const call = t.apiFetchCalls[0];
    check("image task posts to /api/chat/tasks/attachment", call && call.url === "/api/chat/tasks/attachment", call && call.url);
    const form = call && call.options.body;
    check("the assignee is the thread's peer", form && form.get("recipientId") === PEER, form && form.get("recipientId"));
    check("the conversation id is sent", form && form.get("conversationId") === DM_CONVO);
    check("the typed text becomes the caption", form && form.get("caption") === "Fix this label");
    check("the staged image is sent", form && form.get("file") && form.get("file").name === "shot.png");
    check("no text-task socket emit for an image task", !t.emitted.some((e) => e.event === "task:assign"));
    check("staged preview cleared after assigning", t.doc.getElementById("chatAttachPreview").hidden === true);
    check("composer cleared after assigning", t.doc.getElementById("chatMessageInput").value === "");

    // With the socket up, assignAttachmentTask leaves the refresh to the
    // server's task:new event (no double fetch) - so nothing re-renders the
    // Tasks list until that event arrives, exactly as in a real browser.
    check("no duplicate refresh while the socket is connected",
      !t.doc.querySelector("#chatTasksList .chat-task-item"));
    t.fire("task:new", { ...imageTask, id: "img-task-sent", sender_id: ME, recipient_id: PEER });
    await waitFor(() => t.doc.querySelector("#chatTasksList .chat-task-item"));
    const taskRow = t.doc.querySelector("#chatTasksList .chat-task-item");
    check("Tasks tab row shows the image", !!(taskRow && taskRow.querySelector(`img[src="${IMAGE_URL}"]`)));
    check("caption-less Tasks tab row reads 'Image task'",
      taskRow && taskRow.querySelector(".chat-task-item-body").textContent === "Image task");
    t.win.close();
  }

  console.log("\n[PDF TASK] a staged PDF can be assigned as a task and renders as a file card");
  {
    const PDF_URL = "https://example.supabase.co/storage/v1/object/public/GlasafeOPS/chat-attachments/x/invoice.pdf";
    const pdfTask = {
      id: "pdf-task-1", sender_id: PEER, recipient_id: ME, conversation_id: DM_CONVO, kind: "task",
      body: "", task_status: "open", created_at: "2026-09-09T10:00:00",
      attachment_path: "chat-attachments/x/invoice.pdf", attachment_name: "invoice.pdf",
      attachment_type: "application/pdf", attachment_size: 50 * 1024, attachment_url: PDF_URL
    };
    const t = await buildTab({
      routes: {
        [`/api/chat/threads/${DM_CONVO}?limit=20`]: { success: true, data: [pdfTask] },
        "/api/chat/tasks?scope=assigned-to-me": { success: true, data: [pdfTask] }
      }
    });
    t.doc.getElementById("chatToggle").click();
    await delay(30);
    t.doc.getElementById("chatComposeBtn").click();
    await delay(20);
    t.doc.querySelector(`.chat-directory-item[data-user-id="${PEER}"]`).click();
    await waitFor(() => t.doc.getElementById("chatThreadName").textContent === "Anshul Choukany");
    await delay(20);

    const bubble = t.doc.querySelector("#chatThreadMessages .chat-message.task");
    check("PDF task renders in the thread", !!bubble);
    check("thread bubble shows a PDF file card linking to the file",
      !!(bubble && bubble.querySelector(`a.chat-attachment-file[href="${PDF_URL}"]`)));
    check("caption-less heading says 'a PDF'", bubble && /assigned you a PDF/.test(bubble.textContent), bubble && bubble.textContent.trim());

    const attachInput = t.doc.getElementById("chatAttachInput");
    const pdf = new t.win.File([new Uint8Array(900 * 1024)], "invoice.pdf", { type: "application/pdf" });
    Object.defineProperty(attachInput, "files", { value: [pdf], configurable: true });
    attachInput.dispatchEvent(new t.win.Event("change"));
    t.doc.getElementById("chatAssignBtn").click();
    await waitFor(() => t.apiFetchCalls.length > 0);
    await delay(20);
    const call = t.apiFetchCalls[0];
    const sent = call && call.options.body.get("file");
    check("PDF task posts to /api/chat/tasks/attachment", call && call.url === "/api/chat/tasks/attachment", call && call.url);
    check("the PDF is sent unchanged (never shrunk)", sent && sent.name === "invoice.pdf" && sent.type === "application/pdf" && sent.size === 900 * 1024);
    check("the assignee is the thread's peer", call && call.options.body.get("recipientId") === PEER);

    t.fire("task:new", { ...pdfTask, id: "pdf-task-sent", sender_id: ME, recipient_id: PEER });
    await waitFor(() => t.doc.querySelector("#chatTasksList .chat-task-item"));
    const row = t.doc.querySelector("#chatTasksList .chat-task-item");
    check("Tasks tab row shows the PDF card", !!(row && row.querySelector(`a.chat-attachment-file[href="${PDF_URL}"]`)));
    check("caption-less Tasks tab row reads 'PDF task'", row && row.querySelector(".chat-task-item-body").textContent === "PDF task");
    t.win.close();
  }
  {
    const t = await buildTab();
    t.setFocus(false, true);
    t.fire("task:new", {
      id: "pdf-task-2", sender_id: PEER, recipient_id: ME, kind: "task", body: "",
      task_status: "open", created_at: "2026-09-09T10:00:00",
      attachment_path: "chat-attachments/x/invoice.pdf", attachment_type: "application/pdf"
    });
    await delay(30);
    const n = t.notifications[0];
    check("caption-less PDF task notification reads '📄 PDF'", n && n.options.body === "📄 PDF", n && n.options.body);
    t.win.close();
  }

  console.log("\n[SPREADSHEET TASK] CSV/Excel files can be attached and assigned, even when Windows gives them no type");
  {
    const XLSX = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";
    const SHEET_URL = "https://example.supabase.co/storage/v1/object/public/GlasafeOPS/chat-attachments/x/ndr-list.xlsx";
    const sheetTask = {
      id: "sheet-task-1", sender_id: PEER, recipient_id: ME, conversation_id: DM_CONVO, kind: "task",
      body: "", task_status: "open", created_at: "2026-09-09T10:00:00",
      attachment_path: "chat-attachments/x/ndr-list.xlsx", attachment_name: "ndr-list.xlsx",
      attachment_type: XLSX, attachment_size: 30 * 1024, attachment_url: SHEET_URL
    };
    const t = await buildTab({
      routes: {
        [`/api/chat/threads/${DM_CONVO}?limit=20`]: { success: true, data: [sheetTask] },
        "/api/chat/tasks?scope=assigned-to-me": { success: true, data: [sheetTask] }
      }
    });
    t.doc.getElementById("chatToggle").click();
    await delay(30);
    t.doc.getElementById("chatComposeBtn").click();
    await delay(20);
    t.doc.querySelector(`.chat-directory-item[data-user-id="${PEER}"]`).click();
    await waitFor(() => t.doc.getElementById("chatThreadName").textContent === "Anshul Choukany");
    await delay(20);

    const bubble = t.doc.querySelector("#chatThreadMessages .chat-message.task");
    check("spreadsheet task renders a file card", !!(bubble && bubble.querySelector(`a.chat-attachment-file[href="${SHEET_URL}"]`)));
    check("caption-less heading says 'a spreadsheet'", bubble && /assigned you a spreadsheet/.test(bubble.textContent),
      bubble && bubble.textContent.trim());
    check("file picker offers .xls/.xlsx", /\.xlsx/.test(t.doc.getElementById("chatAttachInput").accept) &&
      /\.xls,/.test(t.doc.getElementById("chatAttachInput").accept));

    const attachInput = t.doc.getElementById("chatAttachInput");
    const assignBtn = t.doc.getElementById("chatAssignBtn");
    const preview = t.doc.getElementById("chatAttachPreview");
    function stage(file) {
      Object.defineProperty(attachInput, "files", { value: [file], configurable: true });
      attachInput.dispatchEvent(new t.win.Event("change"));
    }
    async function assign() {
      const before = t.apiFetchCalls.length;
      assignBtn.click();
      await waitFor(() => t.apiFetchCalls.length > before);
      await delay(20);
      const call = t.apiFetchCalls[t.apiFetchCalls.length - 1];
      return { url: call.url, file: call.options.body.get("file"), recipientId: call.options.body.get("recipientId") };
    }

    // Windows often reports an .xlsx with an empty type - it must still be accepted and sent as xlsx.
    stage(new t.win.File([new Uint8Array(4096)], "ndr-list.xlsx", { type: "" }));
    check("untyped .xlsx is staged", preview.hidden === false);
    check("Assign Task offered for an Excel file", assignBtn.hidden === false);
    const xlsx = await assign();
    check("Excel task posts to /api/chat/tasks/attachment", xlsx.url === "/api/chat/tasks/attachment", xlsx.url);
    check("untyped .xlsx is sent with the real Excel type", xlsx.file.type === XLSX && xlsx.file.name === "ndr-list.xlsx",
      `${xlsx.file.name} ${xlsx.file.type}`);
    check("Excel file is not shrunk or renamed", xlsx.file.size === 4096);
    check("Excel task goes to the thread's peer", xlsx.recipientId === PEER);

    // Some Windows setups label a CSV as application/vnd.ms-excel, others as octet-stream.
    stage(new t.win.File(["order_id,status\n52055,NDR\n"], "ndr.csv", { type: "application/octet-stream" }));
    const csv = await assign();
    check("octet-stream .csv is sent as text/csv", csv.file.type === "text/csv", csv.file.type);
    stage(new t.win.File(["a,b"], "legacy.csv", { type: "application/vnd.ms-excel" }));
    const msExcelCsv = await assign();
    check("a CSV typed as vnd.ms-excel keeps that allowed type", msExcelCsv.file.type === "application/vnd.ms-excel");

    t.toasts.length = 0;
    stage(new t.win.File(["x"], "notes.docx", { type: "" }));
    check("unsupported file (.docx) is rejected", preview.hidden === true);
    check("rejection toast names the allowed types", t.toasts.some((x) => /images, PDF, CSV and Excel/.test(x.msg)),
      t.toasts.map((x) => x.msg).join(" | "));

    t.fire("task:new", { ...sheetTask, id: "sheet-task-sent", sender_id: ME, recipient_id: PEER });
    await waitFor(() => t.doc.querySelector("#chatTasksList .chat-task-item"));
    const row = t.doc.querySelector("#chatTasksList .chat-task-item");
    check("caption-less Tasks tab row reads 'Spreadsheet task'",
      row && row.querySelector(".chat-task-item-body").textContent === "Spreadsheet task");
    t.win.close();
  }
  {
    const t = await buildTab();
    t.setFocus(false, true);
    t.fire("task:new", {
      id: "sheet-task-2", sender_id: PEER, recipient_id: ME, kind: "task", body: "",
      task_status: "open", created_at: "2026-09-09T10:00:00",
      attachment_path: "chat-attachments/x/ndr.csv", attachment_type: "text/csv"
    });
    await delay(30);
    const n = t.notifications[0];
    check("caption-less spreadsheet task notification reads '📊 Spreadsheet'", n && n.options.body === "📊 Spreadsheet",
      n && n.options.body);
    t.win.close();
  }

  console.log("\n[IMAGE SHRINK] big images are shrunk to JPEG before upload; GIFs, small files and failures are not");
  {
    const t = await buildTab();
    t.doc.getElementById("chatToggle").click();
    await delay(30);
    t.doc.getElementById("chatComposeBtn").click();
    await delay(20);
    t.doc.querySelector(`.chat-directory-item[data-user-id="${PEER}"]`).click();
    await waitFor(() => t.doc.getElementById("chatThreadName").textContent === "Anshul Choukany");
    await delay(20);

    // jsdom has no image decoding or canvas - stand in for both and record
    // what chat.js asked for.
    const drawn = [];
    let bitmapClosed = 0;
    let bitmapFails = false;
    t.win.createImageBitmap = () => bitmapFails
      ? Promise.reject(new Error("decode failed"))
      : Promise.resolve({ width: 4000, height: 3000, close: () => { bitmapClosed++; } });
    t.win.HTMLCanvasElement.prototype.getContext = () => ({ fillRect() {}, drawImage() {}, fillStyle: "" });
    t.win.HTMLCanvasElement.prototype.toBlob = function (cb, type, quality) {
      drawn.push({ width: this.width, height: this.height, type, quality });
      cb(new t.win.Blob([new Uint8Array(60 * 1024)], { type }));
    };

    const attachInput = t.doc.getElementById("chatAttachInput");
    const big = (name, type) => new t.win.File([new Uint8Array(900 * 1024)], name, { type });
    async function sendVia(buttonId, file) {
      Object.defineProperty(attachInput, "files", { value: [file], configurable: true });
      attachInput.dispatchEvent(new t.win.Event("change"));
      const before = t.apiFetchCalls.length;
      t.doc.getElementById(buttonId).click();
      await waitFor(() => t.apiFetchCalls.length > before);
      await delay(20);
      const call = t.apiFetchCalls[t.apiFetchCalls.length - 1];
      return { url: call.url, file: call.options.body.get("file") };
    }

    const task = await sendVia("chatAssignBtn", big("Gemini_Generated_Image.png", "image/png"));
    check("image task still posts to /api/chat/tasks/attachment", task.url === "/api/chat/tasks/attachment", task.url);
    check("image task upload was re-encoded as JPEG", task.file.type === "image/jpeg" && task.file.name === "Gemini_Generated_Image.jpg",
      `${task.file.name} ${task.file.type}`);
    check("image task upload is the shrunk size", task.file.size === 60 * 1024, task.file.size);
    check("longest side capped at 1600px, aspect kept", drawn[0] && drawn[0].width === 1600 && drawn[0].height === 1200,
      JSON.stringify(drawn[0]));
    check("JPEG quality 0.85", drawn[0] && drawn[0].type === "image/jpeg" && drawn[0].quality === 0.85);
    check("decoded bitmap is released", bitmapClosed === 1, bitmapClosed);

    const msg = await sendVia("chatSendBtn", big("photo.webp", "image/webp"));
    check("image message posts to /api/chat/messages/attachment", msg.url === "/api/chat/messages/attachment", msg.url);
    check("image message upload is shrunk too", msg.file.type === "image/jpeg" && msg.file.name === "photo.jpg",
      `${msg.file.name} ${msg.file.type}`);

    const gif = await sendVia("chatSendBtn", big("loop.gif", "image/gif"));
    check("GIF sent unchanged (keeps animation)", gif.file.name === "loop.gif" && gif.file.size === 900 * 1024);

    const small = await sendVia("chatSendBtn", new t.win.File([new Uint8Array(40 * 1024)], "small.png", { type: "image/png" }));
    check("small image sent unchanged", small.file.name === "small.png" && small.file.size === 40 * 1024);

    const pdf = await sendVia("chatSendBtn", big("invoice.pdf", "application/pdf"));
    check("PDF sent unchanged", pdf.file.name === "invoice.pdf" && pdf.file.type === "application/pdf");

    bitmapFails = true;
    const failed = await sendVia("chatAssignBtn", big("broken.png", "image/png"));
    check("decode failure falls back to the original file", failed.file.name === "broken.png" && failed.file.size === 900 * 1024,
      `${failed.file.name} ${failed.file.size}`);
    check("no canvas work for skipped files", drawn.length === 2, drawn.length);
    t.win.close();
  }

  console.log("\n[PASTE] Ctrl+V of an image stages it; text and Excel-style pastes are left alone");
  {
    const t = await buildTab();
    t.doc.getElementById("chatToggle").click();
    await delay(30);
    t.doc.getElementById("chatComposeBtn").click();
    await delay(20);
    t.doc.querySelector(`.chat-directory-item[data-user-id="${PEER}"]`).click();
    await waitFor(() => t.doc.getElementById("chatThreadName").textContent === "Anshul Choukany");
    await delay(20);

    const input = t.doc.getElementById("chatMessageInput");
    const preview = t.doc.getElementById("chatAttachPreview");
    // jsdom has no ClipboardEvent/DataTransfer - a plain cancelable event with
    // a clipboardData stub shaped like Chrome's is what chat.js reads.
    function paste({ files = [], text = "" } = {}) {
      const e = new t.win.Event("paste", { bubbles: true, cancelable: true });
      Object.defineProperty(e, "clipboardData", {
        value: {
          items: files.map((f) => ({ kind: "file", type: f.type, getAsFile: () => f })),
          files,
          getData: (type) => (type === "text/plain" ? text : "")
        }
      });
      input.dispatchEvent(e);
      return e;
    }
    const png = (bytes = 2048) => new t.win.File([new Uint8Array(bytes)], "image.png", { type: "image/png" });

    const textOnly = paste({ text: "AWB 1234567890" });
    check("text paste is not intercepted", textOnly.defaultPrevented === false);
    check("text paste stages nothing", preview.hidden === true);

    const excel = paste({ files: [png()], text: "order_id\tstatus\n52055\tNDR" });
    check("Excel-style paste (text + picture) pastes the text", excel.defaultPrevented === false);
    check("Excel-style paste stages nothing", preview.hidden === true);

    const pdf = paste({ files: [new t.win.File(["%PDF"], "invoice.pdf", { type: "application/pdf" })] });
    check("pasting a non-image file is ignored", pdf.defaultPrevented === false && preview.hidden === true);

    const tooBig = paste({ files: [png(10 * 1024 * 1024 + 1)] });
    check("oversized pasted image is taken over but rejected", tooBig.defaultPrevented === true && preview.hidden === true);
    check("oversized paste shows the 10 MB toast", t.toasts.some((x) => /10 MB/.test(x.msg)));

    const shot = paste({ files: [png()] });
    check("screenshot paste is intercepted", shot.defaultPrevented === true);
    check("screenshot paste shows the preview chip", preview.hidden === false);
    const chipName = preview.querySelector(".chat-attach-preview__name").textContent;
    check("pasted image gets a readable name", /^pasted-image-\d{8}-\d{6}\.png$/.test(chipName), chipName);
    check("Assign Task offered for a pasted image in a 1:1 chat", t.doc.getElementById("chatAssignBtn").hidden === false);

    t.doc.getElementById("chatSendBtn").click();
    await waitFor(() => t.apiFetchCalls.length > 0);
    await delay(20);
    const call = t.apiFetchCalls[0];
    const sent = call && call.options.body.get("file");
    check("pasted image is sent as an attachment", call && call.url === "/api/chat/messages/attachment", call && call.url);
    check("the sent file is the pasted image", sent && sent.name === chipName && sent.type === "image/png");
    t.win.close();
  }

  console.log("\n[IMAGE TASK] a caption-less image task still notifies with readable text");
  {
    const t = await buildTab();
    t.setFocus(false, true);
    t.fire("task:new", {
      id: "img-task-2", sender_id: PEER, recipient_id: ME, kind: "task", body: "",
      task_status: "open", created_at: "2026-09-09T10:00:00",
      attachment_path: "chat-attachments/x/shot.png", attachment_type: "image/png"
    });
    await delay(30);
    const n = t.notifications[0];
    check("image task raises a notification", !!n, t.notifications.length);
    check("notification body falls back to '📷 Image'", n && n.options.body === "📷 Image", n && n.options.body);
    t.win.close();
  }

  // ===== Group creation =====
  console.log("\n[GROUP] multi-select creation opens a GROUP-badged thread");
  {
    const t = await buildTab();
    t.doc.getElementById("chatToggle").click();
    await delay(30);

    t.doc.getElementById("chatGroupBtn").click();
    await delay(20);
    check("group modal opens", t.doc.getElementById("chatGroupModal").hidden === false);

    t.doc.getElementById("chatGroupTitleInput").value = "Delivery escalations";
    const boxes = t.doc.querySelectorAll(".chat-group-member-checkbox");
    check("both other people are offered as candidates", boxes.length === 2, boxes.length);
    boxes.forEach((box) => {
      box.checked = true;
      box.dispatchEvent(new t.win.Event("change"));
    });

    t.doc.getElementById("chatGroupCreateBtn").click();
    await waitFor(() => t.doc.getElementById("chatThreadName").textContent === "Delivery escalations");

    check("group modal closes on create", t.doc.getElementById("chatGroupModal").hidden === true);
    check("thread opens on the new group", t.doc.getElementById("chatThreadName").textContent === "Delivery escalations");
    check("Assign Task is hidden in a group thread", t.doc.getElementById("chatAssignBtn").hidden === true);
    check("participants toggle is offered in a group thread", t.doc.getElementById("chatParticipantsToggle").hidden === false);

    // A group message notifies with "sender in group" framing, keyed by the
    // group's own conversation id - never the sender's peer id.
    t.doc.getElementById("chatThreadBack").click();
    t.setFocus(false, false);
    t.fire("message:new", {
      id: "group-msg-1",
      sender_id: PEER,
      conversation_id: GROUP_CONVO,
      kind: "message",
      body: "Reattempt scheduled for tomorrow",
      created_at: "2026-09-09T11:00:00"
    });
    await delay(30);
    const groupNote = t.notifications[t.notifications.length - 1];
    check("group notification names sender and group", groupNote && groupNote.title === "Anshul Choukany in Delivery escalations",
      groupNote && groupNote.title);
    check("group notification tag is per-conversation, not per-sender",
      groupNote && groupNote.options.tag === "chat-msg-" + GROUP_CONVO, groupNote && groupNote.options.tag);
    t.win.close();
  }

  // ===== Permission affordances =====
  console.log("\n[PERMISSION] the pill and the denied hint");
  {
    const t = await buildTab({ permission: "default" });
    await delay(20);
    check("pill offered while permission is default", t.doc.getElementById("chatNotifyPill").hidden === false);
    check("denied hint stays hidden", t.doc.getElementById("chatNotifyHint").hidden === true);
    t.win.close();
  }
  {
    const t = await buildTab({ permission: "granted" });
    await delay(20);
    check("pill hidden once granted", t.doc.getElementById("chatNotifyPill").hidden === true);
    t.win.close();
  }
  {
    const t = await buildTab({ permission: "denied" });
    await delay(20);
    check("pill hidden when denied", t.doc.getElementById("chatNotifyPill").hidden === true);
    check("denied hint shown", t.doc.getElementById("chatNotifyHint").hidden === false);

    // A denied permission must not throw when a message arrives.
    t.setFocus(false, true);
    t.fire("message:new", incomingMessage({ id: "denied-msg" }));
    await delay(30);
    check("no notification attempted when denied", t.notifications.length === 0);
    t.win.close();
  }

  // ===== Reconnect =====
  console.log("\n[RECONNECT] counts refresh without a burst of notifications");
  {
    const t = await buildTab();
    const before = t.notifications.length;
    t.fire("connect");   // first connect: init already loaded everything
    await delay(20);
    t.fire("connect");   // a real reconnect
    await delay(30);
    check("reconnect raises no notifications", t.notifications.length === before);
    t.win.close();
  }

  console.log(`\n==== RESULT: ${pass} passed, ${fail} failed ====`);
  process.exit(fail ? 1 : 0);
}

run().catch((e) => { console.error("FATAL", e); process.exit(2); });
