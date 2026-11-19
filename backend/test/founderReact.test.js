const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const http = require("node:http");

const app = require("../server");

test("founder rollout selector honors legacy, preview, react, and query overrides", () => {
  const original = process.env.FOUNDER_DASHBOARD_UI;
  try {
    delete process.env.FOUNDER_DASHBOARD_UI;
    assert.equal(app.founderDashboardUiMode({ query: {} }), "legacy");
    assert.equal(app.founderDashboardUiMode({ query: { ui: "react" } }), "legacy");
    process.env.FOUNDER_DASHBOARD_UI = "preview";
    assert.equal(app.founderDashboardUiMode({ query: {} }), "legacy");
    assert.equal(app.founderDashboardUiMode({ query: { ui: "react" } }), "react");
    assert.equal(app.founderDashboardUiMode({ query: { ui: "legacy" } }), "legacy");
    process.env.FOUNDER_DASHBOARD_UI = "react";
    assert.equal(app.founderDashboardUiMode({ query: {} }), "react");
    assert.equal(app.founderDashboardUiMode({ query: { ui: "legacy" } }), "legacy");
  } finally {
    if (original === undefined) delete process.env.FOUNDER_DASHBOARD_UI;
    else process.env.FOUNDER_DASHBOARD_UI = original;
  }
});

test("founder React build contains only generated assets and a protected entry", async () => {
  assert.equal(fs.existsSync(path.join(__dirname, "../dist/founder/index.html")), true);
  const asset = fs.readdirSync(path.join(__dirname, "../dist/founder/assets")).find(name => name.endsWith(".js"));
  assert.ok(asset);
  const server = http.createServer(app);
  await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
  const port = server.address().port;
  try {
    const response = await fetch(`http://127.0.0.1:${port}/founder-ui/assets/${asset}`);
    assert.equal(response.status, 200);
    assert.match(response.headers.get("content-type") || "", /javascript/);
    const protectedResponse = await fetch(`http://127.0.0.1:${port}/founder-dashboard.html`, { redirect: "manual" });
    assert.equal(protectedResponse.status, 302);
    assert.match(protectedResponse.headers.get("location") || "", /login/);
  } finally {
    await new Promise(resolve => server.close(resolve));
  }
});

test("incentive settings handler no longer references unrelated order log variables", () => {
  const source = fs.readFileSync(path.join(__dirname, "../server.js"), "utf8");
  const start = source.indexOf('app.post("/api/incentive-engine/settings"');
  const end = source.indexOf('app.get("/api/incentive-engine/agents"', start);
  const block = source.slice(start, end);
  assert.doesNotMatch(block, /masterRow|orderId|insertCodOrderLogs/);
});
