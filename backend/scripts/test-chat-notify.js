// Behaviour test for the chat notification path in frontend/js/chat.js using
// jsdom (no browser, no network, no DB). Covers the focused/unfocused split,
// cross-tab de-duplication, notification shape, the in-page popup, and the
// permission affordances.
//
// jsdom has no Notification API and does not track real window focus, so both
// are stubbed: document.hidden and document.hasFocus() are the only inputs the
// code reads, and the stub records every notification it is asked to raise.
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

const DIRECTORY = [
  { id: ME, employee_name: "Own User", designation: "Ops", online: true },
  { id: PEER, employee_name: "Anshul Choukany", designation: "CS", online: true }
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
  const routes = {
    "/api/chat/directory": { success: true, data: DIRECTORY },
    "/api/chat/conversations": { success: true, data: [] },
    "/api/chat/unread-count": { success: true, totalUnread: 0, byPeer: {} },
    "/api/chat/tasks?scope=assigned-to-me": { success: true, data: [] }
  };

  win.eval(premiumUxJs);
  win.PremiumUX.fetchCurrentUser = () => Promise.resolve({ id: ME, employeeName: "Own User" });
  win.PremiumUX.apiJson = (url) => {
    if (routes[url]) return Promise.resolve(routes[url]);
    return Promise.resolve({ success: true, data: [] });
  };
  const toasts = [];
  win.PremiumUX.toast = (msg, type) => toasts.push({ msg, type });

  win.eval(chatJs);
  win.document.dispatchEvent(new win.Event("DOMContentLoaded"));
  await waitFor(() => handlers["message:new"]);

  return {
    dom,
    win,
    doc: win.document,
    notifications,
    toasts,
    emitted,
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
    recipient_id: ME,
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
    check("tag is per-conversation", n && n.options.tag === "chat-msg-" + PEER, n && n.options.tag);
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

  console.log("\n[OWN MESSAGE] the sender is never notified about themselves");
  {
    const t = await buildTab();
    t.setFocus(false, false);
    t.fire("message:new", incomingMessage({ id: "msg-4", sender_id: ME, recipient_id: PEER }));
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
