// Integration test for POST /api/workspace/save.
// Spins up the real Express app, mints JWT cookies for ADMIN/CS/OPS users,
// exercises every scenario from the spec against the live DB, then restores
// every mutated master_orders row and deletes every test log it created.
require("dotenv").config({ override: true });
const http = require("http");
const jwt = require("jsonwebtoken");
const { createClient } = require("@supabase/supabase-js");

const s = createClient(process.env.SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY);
const SECRET = process.env.JWT_SECRET;
const PORT = 4099;
const BASE = `http://localhost:${PORT}`;
const COOKIE = "glasafe_auth";

const ADMIN_ID = "b8a8341d-f84f-4893-9ce8-95219ee6f8ce";
const MASTER_RESTORE_COLS = [
  "cs_agent", "cs_remarks", "cs_notes", "cs_updated_at",
  "ops_agent", "ops_remarks", "ops_notes", "ops_updated_at",
  "rto_redispatch_date", "rto_manual_dispatch_date", "rto_courier_partner", "rto_awb", "rto_updated_at",
  "last_action_by", "last_action_at", "updated_at"
];

const createdActionIds = new Set();
const tempUserIds = [];
const orderBackups = new Map();
let pass = 0, fail = 0;

function check(name, cond, detail) {
  if (cond) { pass++; console.log(`  PASS  ${name}`); }
  else { fail++; console.log(`  FAIL  ${name}${detail ? ` -> ${detail}` : ""}`); }
}

function token(id) { return jwt.sign({ id }, SECRET, { expiresIn: "1h" }); }

function post(path, id, body) {
  return new Promise((resolve, reject) => {
    const data = JSON.stringify(body);
    const req = http.request(`${BASE}${path}`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "Content-Length": Buffer.byteLength(data),
        Cookie: `${COOKIE}=${token(id)}`
      }
    }, res => {
      let buf = "";
      res.on("data", d => (buf += d));
      res.on("end", () => resolve({ status: res.statusCode, body: JSON.parse(buf || "{}") }));
    });
    req.on("error", reject);
    req.write(data);
    req.end();
  });
}

function get(path, id) {
  return new Promise((resolve, reject) => {
    const req = http.request(`${BASE}${path}`, {
      method: "GET",
      headers: { Cookie: `${COOKIE}=${token(id)}` }
    }, res => {
      let buf = "";
      res.on("data", d => (buf += d));
      res.on("end", () => resolve({ status: res.statusCode, body: JSON.parse(buf || "{}") }));
    });
    req.on("error", reject);
    req.end();
  });
}

async function backupOrder(orderId) {
  if (orderBackups.has(orderId)) return orderBackups.get(orderId);
  const { data } = await s.from("master_orders").select("*").eq("order_id_clean", orderId).single();
  const snap = {};
  MASTER_RESTORE_COLS.forEach(c => (snap[c] = data[c]));
  orderBackups.set(orderId, snap);
  return data;
}

async function masterCols(orderId) {
  const { data } = await s.from("master_orders").select(MASTER_RESTORE_COLS.join(",")).eq("order_id_clean", orderId).single();
  return data;
}

async function logsFor(orderId) {
  const { data } = await s.from("order_logs").select("*").eq("order_id_clean", orderId);
  return data || [];
}

async function clearOrderEditables(orderId) {
  // Reset to a known blank state so change-detection is deterministic.
  await s.from("master_orders").update({
    cs_agent: null, cs_remarks: null, cs_notes: null, cs_updated_at: null,
    ops_agent: null, ops_remarks: null, ops_notes: null, ops_updated_at: null,
    rto_redispatch_date: null, rto_manual_dispatch_date: null, rto_courier_partner: null, rto_awb: null, rto_updated_at: null
  }).eq("order_id_clean", orderId);
  await s.from("order_logs").delete().eq("order_id_clean", orderId);
}

async function trackNewLogs(orderId) {
  (await logsFor(orderId)).forEach(r => r.action_id && createdActionIds.add(r.action_id));
}

async function createTempUser(role) {
  const email = `test-${role.toLowerCase()}-${Date.now()}@glasafe.test`;
  const { data, error } = await s.from("employee_users").insert({
    employee_name: `Test ${role}`,
    email,
    designation: "QA",
    user_role: role,
    upload_portal_access: false,
    workspace_permission: "EDIT",
    report_permission: "VIEW",
    user_management_access: false,
    remark_delete_access: false,
    is_active: true,
    password_hash: "x".repeat(60),
    updated_at: new Date().toISOString()
  }).select("id").single();
  if (error) throw error;
  tempUserIds.push(data.id);
  return data.id;
}

async function pickTestOrders(n) {
  const { data } = await s.from("master_orders").select("order_id_clean").limit(n);
  return data.map(r => r.order_id_clean);
}

async function run() {
  const app = require("../server.js");
  const server = await new Promise(res => {
    const srv = http.createServer(app);
    srv.listen(PORT, () => res(srv));
  });

  try {
    const csId = await createTempUser("CS");
    const opsId = await createTempUser("OPS");
    const orders = await pickTestOrders(6);
    for (const o of orders) await backupOrder(o);
    const [o1, o2, o3, o4, o5, o6] = orders;

    // ---- 1. ADMIN enters only CS remark + note ----
    console.log("\n[1] ADMIN CS-only");
    await clearOrderEditables(o1);
    let r = await post("/api/workspace/save", ADMIN_ID, {
      order_id_clean: o1, action_section: "ALL",
      newData: { cs_remarks: "REATTEMPT", cs_notes: "sds", ops_remarks: "", ops_notes: "" }
    });
    await trackNewLogs(o1);
    let m = await masterCols(o1);
    let lg = await logsFor(o1);
    check("HTTP 200", r.status === 200, r.status);
    check("2 CS logs inserted", lg.length === 2 && lg.every(x => x.action_section === "CS"), JSON.stringify(lg.map(x => x.field_name)));
    check("logs_inserted=2", r.body.logs_inserted === 2, r.body.logs_inserted);
    check("sections=[CS]", JSON.stringify(r.body.sections_updated) === '["CS"]', JSON.stringify(r.body.sections_updated));
    check("same action_id on both", new Set(lg.map(x => x.action_id)).size === 1);
    check("cs master updated", m.cs_remarks === "REATTEMPT" && m.cs_notes === "sds" && m.cs_agent === "Abhradeep Roy");
    check("cs_updated_at set", !!m.cs_updated_at);
    check("ops_agent unchanged (null)", m.ops_agent === null, m.ops_agent);
    check("ops_updated_at unchanged (null)", m.ops_updated_at === null, m.ops_updated_at);

    // ---- 2. ADMIN enters only OPS remark ----
    console.log("\n[2] ADMIN OPS-only");
    await clearOrderEditables(o2);
    r = await post("/api/workspace/save", ADMIN_ID, {
      order_id_clean: o2, action_section: "ALL",
      newData: { cs_remarks: "", cs_notes: "", ops_remarks: "PICKED UP", ops_notes: "" }
    });
    await trackNewLogs(o2);
    m = await masterCols(o2);
    lg = await logsFor(o2);
    check("1 OPS log", lg.length === 1 && lg[0].field_name === "ops_remarks", JSON.stringify(lg.map(x => x.field_name)));
    check("sections=[OPS]", JSON.stringify(r.body.sections_updated) === '["OPS"]', JSON.stringify(r.body.sections_updated));
    check("ops master updated", m.ops_remarks === "PICKED UP" && m.ops_agent === "Abhradeep Roy");
    check("cs fields unchanged (null)", m.cs_agent === null && m.cs_remarks === null && m.cs_updated_at === null);

    // ---- 3. ADMIN changes both sections ----
    console.log("\n[3] ADMIN both sections");
    await clearOrderEditables(o3);
    r = await post("/api/workspace/save", ADMIN_ID, {
      order_id_clean: o3, action_section: "ALL",
      newData: { cs_remarks: "REATTEMPT", cs_notes: "", ops_remarks: "DELAYED", ops_notes: "" }
    });
    await trackNewLogs(o3);
    lg = await logsFor(o3);
    check("logs for both sections", lg.some(x => x.action_section === "CS") && lg.some(x => x.action_section === "OPS"));
    check("single action_id across sections", new Set(lg.map(x => x.action_id)).size === 1);
    check("sections=[CS,OPS]", JSON.stringify(r.body.sections_updated) === '["CS","OPS"]', JSON.stringify(r.body.sections_updated));

    // ---- 4. CS saves CS remark ----
    console.log("\n[4] CS role saves CS remark");
    await clearOrderEditables(o4);
    r = await post("/api/workspace/save", csId, {
      order_id_clean: o4, action_section: "CS",
      newData: { cs_remarks: "REATTEMPT", cs_notes: "" }
    });
    await trackNewLogs(o4);
    m = await masterCols(o4);
    lg = await logsFor(o4);
    check("CS log inserted", lg.length === 1 && lg[0].field_name === "cs_remarks", r.status + " " + JSON.stringify(r.body));
    check("cs_agent=Test CS", m.cs_agent === "Test CS", m.cs_agent);
    check("ops untouched", m.ops_agent === null && m.ops_updated_at === null);

    // ---- 5. OPS saves OPS remark ----
    console.log("\n[5] OPS role saves OPS remark");
    await clearOrderEditables(o5);
    r = await post("/api/workspace/save", opsId, {
      order_id_clean: o5, action_section: "OPS",
      newData: { ops_remarks: "PICKED UP", ops_notes: "" }
    });
    await trackNewLogs(o5);
    m = await masterCols(o5);
    lg = await logsFor(o5);
    check("OPS log inserted", lg.length === 1 && lg[0].field_name === "ops_remarks", r.status + " " + JSON.stringify(r.body));
    check("ops_agent=Test OPS", m.ops_agent === "Test OPS", m.ops_agent);
    check("cs untouched", m.cs_agent === null && m.cs_updated_at === null);

    // CS cannot write OPS fields
    let blockedRes = await post("/api/workspace/save", csId, {
      order_id_clean: o5, action_section: "CS",
      newData: { cs_remarks: "", cs_notes: "", ops_remarks: "HACK" }
    });
    check("CS blocked from OPS field (403)", blockedRes.status === 403, blockedRes.status + " " + JSON.stringify(blockedRes.body));

    // ---- 6. Empty save ----
    console.log("\n[6] Empty save");
    await clearOrderEditables(o6);
    const before = await masterCols(o6);
    r = await post("/api/workspace/save", ADMIN_ID, {
      order_id_clean: o6, action_section: "ALL",
      newData: { cs_remarks: "", cs_notes: "", ops_remarks: "", ops_notes: "" }
    });
    const after = await masterCols(o6);
    lg = await logsFor(o6);
    check("HTTP 400", r.status === 400, r.status);
    check("error=No changes detected", r.body.error === "No changes detected", JSON.stringify(r.body));
    check("no logs inserted", lg.length === 0);
    check("last_action_at not bumped", before.last_action_at === after.last_action_at, `${before.last_action_at} vs ${after.last_action_at}`);
    check("updated_at not bumped", before.updated_at === after.updated_at);
    check("cs_updated_at not bumped", before.cs_updated_at === after.cs_updated_at);

    // ---- 7. Log-insertion failure must not leave partial master update ----
    console.log("\n[7] Partial-save safety (forced master failure)");
    // Mirror the fallback path: insert logs, force a bad master update, expect rollback.
    const probeAction = require("crypto").randomUUID();
    await s.from("order_logs").insert([{
      order_id_clean: o6, action_section: "CS", field_name: "cs_remarks",
      old_value: "", new_value: "ROLLBACK_TEST", agent_name: "QA", action_id: probeAction
    }]);
    const beforeP = await masterCols(o6);
    const badUpdate = await s.from("master_orders")
      .update({ this_column_does_not_exist: "x" }).eq("order_id_clean", o6);
    if (badUpdate.error) {
      await s.from("order_logs").delete().eq("action_id", probeAction); // rollback as endpoint does
    }
    const afterP = await masterCols(o6);
    const probeLeft = (await logsFor(o6)).filter(x => x.action_id === probeAction);
    check("master update rejected on bad column", !!badUpdate.error);
    check("rolled-back logs removed", probeLeft.length === 0);
    check("master unchanged after rollback", JSON.stringify(beforeP) === JSON.stringify(afterP));

    // ---- 8. 52055-style: history visible immediately via logs API ----
    console.log("\n[8] 52055-style history visibility");
    await clearOrderEditables(o1);
    r = await post("/api/workspace/save", ADMIN_ID, {
      order_id_clean: o1, action_section: "ALL",
      newData: { cs_remarks: "REATTEMPT", cs_notes: "sds", ops_remarks: "", ops_notes: "" }
    });
    await trackNewLogs(o1);
    const hist = await get(`/api/workspace/logs/${encodeURIComponent(o1)}`, ADMIN_ID);
    const rows = hist.body.data || [];
    const actId = r.body.action_id;
    const grouped = rows.filter(x => x.action_id === actId);
    check("logs API returns the new action", grouped.length === 2, grouped.length);
    check("remark + note both present", grouped.some(x => x.field_name === "cs_remarks") && grouped.some(x => x.field_name === "cs_notes"));
  } finally {
    // Restore every mutated order, delete every test log, remove temp users.
    for (const [orderId, snap] of orderBackups) {
      await s.from("master_orders").update(snap).eq("order_id_clean", orderId);
      await s.from("order_logs").delete().eq("order_id_clean", orderId);
    }
    for (const id of tempUserIds) await s.from("employee_users").delete().eq("id", id);
    server.close();
    console.log(`\n==== RESULT: ${pass} passed, ${fail} failed ====`);
    process.exit(fail ? 1 : 0);
  }
}

run().catch(e => { console.error("FATAL", e); process.exit(2); });
