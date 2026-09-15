const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const frontendDir = path.join(__dirname, "../../frontend");
const guardJs = fs.readFileSync(path.join(frontendDir, "js/session-guard.js"), "utf8");
const loginHtml = fs.readFileSync(path.join(frontendDir, "login.html"), "utf8");

const PROTECTED_PAGES = [
  "index.html", "work.html", "ops-workspace.html", "cod-confirmation.html", "cs-workspace.html",
  "abc-workspace.html", "report.html", "founder-dashboard.html", "users.html"
];

// Runs the real guard against a stubbed browser and records what it did.
function runGuard({ navType, legacyType, pathname = "/work.html", search = "?x=1" } = {}) {
  const calls = { stop: 0, replace: [] };
  const style = {};
  const performance = {
    getEntriesByType: (kind) => (kind === "navigation" && navType ? [{ type: navType }] : []),
    navigation: legacyType === undefined ? undefined : { type: legacyType }
  };
  const window = { performance, stop: () => { calls.stop++; } };
  const sandbox = {
    window,
    document: { documentElement: { style } },
    location: { pathname, search, replace: (url) => calls.replace.push(url) }
  };
  vm.runInNewContext(guardJs, sandbox);
  return { calls, style };
}

test("a reload sends the tab to login with the page as next, before page scripts run", () => {
  const { calls, style } = runGuard({ navType: "reload" });
  assert.deepEqual(calls.replace, ["/login.html?next=%2Fwork.html%3Fx%3D1"]);
  assert.equal(calls.stop, 1);
  assert.equal(style.visibility, "hidden");
});

test("ordinary navigation, new tabs and Back/Forward are left alone", () => {
  for (const navType of ["navigate", "back_forward", "prerender"]) {
    const { calls, style } = runGuard({ navType });
    assert.deepEqual(calls.replace, [], navType);
    assert.equal(calls.stop, 0, navType);
    assert.equal(style.visibility, undefined, navType);
  }
});

test("browsers without Navigation Timing L2 fall back to performance.navigation", () => {
  assert.deepEqual(runGuard({ legacyType: 1 }).calls.replace, ["/login.html?next=%2Fwork.html%3Fx%3D1"]);
  assert.deepEqual(runGuard({ legacyType: 0 }).calls.replace, []);
  assert.deepEqual(runGuard({}).calls.replace, []);
});

test("login.html only honours a bare same-origin page path as next", () => {
  const match = loginHtml.match(/const SAFE_NEXT = (\/.+\/i);/);
  assert.ok(match, "SAFE_NEXT regex not found in login.html");
  const SAFE_NEXT = vm.runInNewContext(match[1]);

  for (const ok of ["/work.html", "/report.html?tab=team", "/founder-dashboard.html"]) {
    assert.equal(SAFE_NEXT.test(ok), true, ok);
  }
  for (const bad of [
    "//evil.example/work.html", "https://evil.example/work.html", "javascript:alert(1)",
    "/work.html#frag", "/../work.html", "/api/auth/logout", "/login.html", "/login.html?next=/work.html",
    "work.html", "/work.html\n"
  ]) {
    assert.equal(SAFE_NEXT.test(bad), false, JSON.stringify(bad));
  }
});

test("every protected page loads the guard in <head>, and login.html does not", () => {
  for (const page of PROTECTED_PAGES) {
    const html = fs.readFileSync(path.join(frontendDir, page), "utf8");
    const head = html.slice(0, html.indexOf("</head>"));
    assert.match(head, /<script src="\.\/js\/session-guard\.js\?v=\d{8}"><\/script>/, page);
  }
  // Loading it there would bounce a refreshed login page to itself forever.
  assert.doesNotMatch(loginHtml, /<script[^>]+session-guard\.js/);
});
