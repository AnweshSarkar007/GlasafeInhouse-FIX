const test = require("node:test");
const assert = require("node:assert/strict");
const http = require("node:http");
const jwt = require("jsonwebtoken");

process.env.SUPABASE_URL = "http://127.0.0.1:1";
process.env.SUPABASE_SERVICE_ROLE_KEY = "test-only-not-a-real-key";
process.env.JWT_SECRET = "test-only-not-a-real-secret";
const employeeId = "00000000-0000-4000-8000-000000000001";
const savedId = "00000000-0000-4000-8000-000000000002";
const savedFollowupId = "00000000-0000-4000-8000-000000000003";
const calls = [];
let rpcError = null;
let creatorAccess = true;
let creatorViewAccess = true;
let creatorStageAccess = true;
let employeeRole = "NON_ADMIN";
const db = {
  async rpc(name, params) {
    calls.push({ kind: "rpc", name, params });
    if (name === "list_influencers_page") return { data: { data: [{ id: savedId, name: "Aanya", instagram_username: "aanya", followers_count: "9007199254740993" }], total: 1, hasMore: false }, error: null };
    if (name === "list_influencer_followups_page") return { data: { data: [{ id: "followup", influencer_id: savedId, quoted_price: "12000.50" }], total: 1, hasMore: false }, error: null };
    return rpcError ? { data: null, error: rpcError } : {
      data: { profile: { id: savedId, ...params.p_profile }, followup: params.p_followup ? { id: "followup", ...params.p_followup } : null },
      error: null
    };
  },
  from(table) {
    calls.push({ kind: "from", table });
    return {
      select() { return this; }, order() { return this; }, eq() { return this; },
      range() { return Promise.resolve({ data: [{ id: savedId, name: "Aanya", instagram_username: "aanya", followers_count: "1500" }], count: 1, error: null }); },
      insert(payload) { calls.push({ kind: "insert", table, payload }); return this; },
      delete() { calls.push({ kind: "delete", table }); return this; },
      single() { return Promise.resolve({ data: { id: "followup", influencer_id: savedId }, error: null }); },
      maybeSingle() { return Promise.resolve({ data: { id: savedFollowupId, influencer_id: savedId }, error: null }); }
    };
  }
};
require("@supabase/supabase-js").createClient = () => db;
require("../services/authCore").loadEmployeeById = async id => id === employeeId
  ? { id, employee_name: "Staff", user_role: employeeRole, instagram_creator_access: creatorAccess, instagram_creator_view_access: creatorViewAccess, instagram_creator_edit_access: creatorAccess, instagram_creator_decision_access: creatorStageAccess, instagram_creator_approach_access: creatorStageAccess, instagram_creator_negotiation_access: creatorStageAccess, instagram_creator_execution_access: creatorStageAccess, instagram_creator_payment_access: creatorStageAccess, is_active: true } : null;
const app = require("../server");
const cookie = `glasafe_auth=${jwt.sign({ id: employeeId }, process.env.JWT_SECRET)}`;

async function serve(callback) {
  const server = http.createServer(app);
  await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
  try { return await callback(`http://127.0.0.1:${server.address().port}`); }
  finally { await new Promise(resolve => server.close(resolve)); }
}

const profile = { name: " Aanya ", instagram_username: "AANYA", followers_count: "1500", previously_worked: false };
const followup = { topic_discussed: "Launch", quoted_price: "12000.50", status: "pending" };

test("creator save access is explicit while signed-in staff can still read", async () => {
  creatorAccess = false;
  creatorViewAccess = true;
  creatorStageAccess = false;
  try {
    await serve(async base => {
      const headers = { Cookie: cookie, Origin: base, "Content-Type": "application/json" };
      for (const role of ["NON_ADMIN", "ADMIN"]) {
        employeeRole = role;
        calls.length = 0;
        const list = await fetch(`${base}/api/influencers`, { headers: { Cookie: cookie } });
        assert.equal(list.status, 200);
        const history = await fetch(`${base}/api/influencers/${savedId}/followups`, { headers: { Cookie: cookie } });
        assert.equal(history.status, 200);
        calls.length = 0;
        const create = await fetch(`${base}/api/influencers`, { method: "POST", headers, body: JSON.stringify({ profile }) });
        assert.equal(create.status, 403);
        const add = await fetch(`${base}/api/influencers/${savedId}/followups`, { method: "POST", headers, body: JSON.stringify(followup) });
        assert.equal(add.status, 403);
        const negotiation = await fetch(`${base}/api/influencers/${savedId}/negotiation`, { method: "PATCH", headers, body: JSON.stringify({ negotiation_decision: "team_accepted" }) });
        assert.equal(negotiation.status, 403);
        const remove = await fetch(`${base}/api/influencers/${savedId}/followups/${savedFollowupId}`, { method: "DELETE", headers });
        assert.equal(remove.status, 403);
        assert.equal(calls.length, 0);
      }
    });
  } finally {
    creatorAccess = true;
    creatorViewAccess = true;
    creatorStageAccess = true;
    employeeRole = "NON_ADMIN";
  }
});

test("Instagram Founders Dashboard creator APIs are admin-only", async () => {
  employeeRole = "NON_ADMIN";
  try {
    await serve(async base => {
      const headers = { Cookie: cookie };
      for (const path of [
        "/api/influencers/metrics",
        "/api/influencers/quotation-status/availability",
        "/api/influencers/founder-price/availability"
      ]) {
        calls.length = 0;
        const response = await fetch(`${base}${path}`, { headers });
        assert.equal(response.status, 403, path);
        assert.match((await response.json()).error, /admin access required/i);
        assert.equal(calls.length, 0, path);
      }
    });
  } finally {
    employeeRole = "NON_ADMIN";
  }
});

test("creator API requires an active login, validates payloads and saves profile plus first follow-up atomically", async () => {
  calls.length = 0;
  await serve(async base => {
    const writeHeaders = { Cookie: cookie, Origin: base, "Content-Type": "application/json" };
    const unauth = await fetch(`${base}/api/influencers`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ profile }) });
    assert.equal(unauth.status, 401);
    assert.equal(calls.length, 0);
    const missingOrigin = await fetch(`${base}/api/influencers`, { method: "POST", headers: { Cookie: cookie, "Content-Type": "application/json" }, body: JSON.stringify({ profile }) });
    assert.equal(missingOrigin.status, 403);
    const crossSite = await fetch(`${base}/api/influencers`, { method: "POST", headers: { ...writeHeaders, Origin: "https://evil.example" }, body: JSON.stringify({ profile }) });
    assert.equal(crossSite.status, 403);
    assert.equal(calls.length, 0);
    const invalid = await fetch(`${base}/api/influencers`, { method: "POST", headers: writeHeaders, body: JSON.stringify({ profile: { ...profile, followers_count: "1.3" } }) });
    assert.equal(invalid.status, 400);
    assert.equal(calls.length, 0);
    const saved = await fetch(`${base}/api/influencers`, { method: "POST", headers: writeHeaders, body: JSON.stringify({ profile, followup }) });
    assert.equal(saved.status, 201);
    const response = await saved.json();
    assert.equal(response.data.profile.id, savedId);
    assert.equal(response.data.followup.topic_discussed, "Launch");
    assert.equal(calls.length, 1);
    assert.equal(calls[0].name, "create_influencer_with_followup");
    assert.equal(calls[0].params.p_profile.instagram_username, "aanya");
    assert.equal(calls[0].params.p_followup.quoted_price, "12000.50");
  });
});

test("creator API maps duplicate usernames and missing schema without claiming a save", async () => {
  await serve(async base => {
    rpcError = { code: "23505" };
    try {
      const duplicate = await fetch(`${base}/api/influencers`, { method: "POST", headers: { Cookie: cookie, Origin: base, "Content-Type": "application/json" }, body: JSON.stringify({ profile }) });
      assert.equal(duplicate.status, 409);
      rpcError = { code: "PGRST202" };
      const missing = await fetch(`${base}/api/influencers`, { method: "POST", headers: { Cookie: cookie, Origin: base, "Content-Type": "application/json" }, body: JSON.stringify({ profile }) });
      assert.equal(missing.status, 503);
      assert.match((await missing.json()).error, /storage is not ready/i);
    } finally { rpcError = null; }
  });
});

test("creator writes accept HTTPS on the request host even without production NODE_ENV", async () => {
  const previousEnv = process.env.NODE_ENV;
  process.env.NODE_ENV = "development";
  try {
    await serve(async base => {
      // Node fetch replaces Host with the socket address; use a raw HTTP request
      // to simulate a reverse proxy preserving the public Host header.
      const post = (path, origin, body) => new Promise((resolve, reject) => {
        const payload = JSON.stringify(body);
        const request = http.request(new URL(path, base), {
          method: "POST",
          headers: { Cookie: cookie, Host: "portal.example", Origin: origin, "Content-Type": "application/json", "Content-Length": Buffer.byteLength(payload) }
        }, response => {
          response.resume();
          response.on("end", () => resolve(response.statusCode));
        });
        request.on("error", reject);
        request.end(payload);
      });
      assert.equal(await post("/api/influencers", "https://portal.example", { profile }), 201);
      assert.equal(await post(`/api/influencers/${savedId}/followups`, "https://portal.example", followup), 201);
      assert.equal(await post("/api/influencers", "http://portal.example", { profile }), 403);
    });
  } finally {
    if (previousEnv === undefined) delete process.env.NODE_ENV;
    else process.env.NODE_ENV = previousEnv;
  }
});

test("authenticated creators are listed and another follow-up can be added", async () => {
  await serve(async base => {
    const listing = await fetch(`${base}/api/influencers`, { headers: { Cookie: cookie } });
    assert.equal(listing.status, 200);
    assert.equal((await listing.json()).data[0].id, savedId);
    assert.ok(calls.some(call => call.name === "list_influencers_page"));
    const saved = await fetch(`${base}/api/influencers/${savedId}/followups`, { method: "POST", headers: { Cookie: cookie, Origin: base, "Content-Type": "application/json" }, body: JSON.stringify(followup) });
    assert.equal(saved.status, 201);
    assert.equal((await saved.json()).data.influencer_id, savedId);
    const history = await fetch(`${base}/api/influencers/${savedId}/followups`, { headers: { Cookie: cookie } });
    assert.equal(history.status, 200);
    assert.equal((await history.json()).data.length, 1);
    assert.ok(calls.some(call => call.name === "list_influencer_followups_page"));
  });
});

test("creator writers can delete one saved follow-up", async () => {
  calls.length = 0;
  await serve(async base => {
    const removed = await fetch(`${base}/api/influencers/${savedId}/followups/${savedFollowupId}`, {
      method: "DELETE",
      headers: { Cookie: cookie, Origin: base }
    });
    assert.equal(removed.status, 200);
    assert.deepEqual((await removed.json()).data, { id: savedFollowupId, influencer_id: savedId });
    assert.ok(calls.some(call => call.kind === "delete" && call.table === "influencer_followups"));
  });
});
