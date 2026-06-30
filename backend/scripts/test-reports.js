// Integration + logic tests for the Operations Performance Report and the
// Daily NDR Work Report. Boots the real Express app, mints JWT cookies, inserts
// disposable synthetic data on a far-future date (RPTTEST*), asserts KPI math,
// permissions, and CSV export, then cleans everything up.
require("dotenv").config({ override: true });
const http = require("http");
const jwt = require("jsonwebtoken");
const { createClient } = require("@supabase/supabase-js");
const eng = require("./../services/reportEngine");

const s = createClient(process.env.SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY);
const SECRET = process.env.JWT_SECRET;
const PORT = 4098;
const BASE = `http://localhost:${PORT}`;
const COOKIE = "glasafe_auth";
const ADMIN_ID = "b8a8341d-f84f-4893-9ce8-95219ee6f8ce"; // Abhradeep Roy, FULL
const D = "2031-03-10";
const D2 = "2031-03-11";
const D3 = "2031-03-12";

let pass = 0, fail = 0;
const tmpUsers = [];
function check(name, cond, detail) {
  if (cond) { pass++; console.log(`  PASS  ${name}`); }
  else { fail++; console.log(`  FAIL  ${name}${detail !== undefined ? ` -> ${detail}` : ""}`); }
}
const token = id => jwt.sign({ id }, SECRET, { expiresIn: "1h" });

function req(method, path, id) {
  return new Promise((resolve, reject) => {
    const r = http.request(`${BASE}${path}`, { method, headers: { Cookie: `${COOKIE}=${token(id)}` } }, res => {
      let buf = ""; res.on("data", d => buf += d);
      res.on("end", () => resolve({ status: res.statusCode, headers: res.headers, raw: buf,
        json: (() => { try { return JSON.parse(buf); } catch { return null; } })() }));
    });
    r.on("error", reject); r.end();
  });
}

async function createUser(role, reportPerm) {
  const email = `rpt-${role}-${reportPerm}-${Date.now()}@glasafe.test`;
  const { data, error } = await s.from("employee_users").insert({
    employee_name: `RPT ${role} ${reportPerm}`, email, designation: "QA", user_role: role,
    upload_portal_access: false, workspace_permission: "VIEW", report_permission: reportPerm,
    user_management_access: false, remark_delete_access: false, is_active: true,
    password_hash: "x".repeat(60), updated_at: new Date().toISOString()
  }).select("id").single();
  if (error) throw error;
  tmpUsers.push(data.id);
  return data.id;
}

// ---- synthetic journey scenario ----
async function seed() {
  const J = (order_id_clean, event_type, code, date, hour, extra = {}) => ({
    order_id_clean, event_type, event_date: date, created_at: `${date}T${String(hour).padStart(2, "0")}:00:00`,
    transition_at: `${date}T${String(hour).padStart(2, "0")}:00:00`,
    transition_code: code, previous_event_type: extra.prev || null,
    awb: extra.awb || ("AWB" + order_id_clean), order_value: extra.val ?? 500, source_action_id: extra.sid || null
  });
  // The table is unique on (order_id_clean, event_date, event_type), so the two
  // RTO recovery transitions for R1 are placed on later dates (as happens when a
  // manual dispatch / new order occurs days after the RTO arrival).
  const rows = [
    J("RPTTEST-N1", "NDR", null, D, 5),
    J("RPTTEST-N2", "NDR", null, D, 5), J("RPTTEST-N2", "DELIVERED", "NDR_TO_DELIVERED", D, 8, { prev: "NDR" }),
    J("RPTTEST-N3", "NDR", null, D, 5), J("RPTTEST-N3", "RTO", "NDR_TO_RTO", D, 8, { prev: "NDR" }),
    J("RPTTEST-O1", "OFD", null, D, 5),
    J("RPTTEST-O2", "OFD", null, D, 5), J("RPTTEST-O2", "DELIVERED", "OFD_TO_DELIVERED", D, 8, { prev: "OFD" }),
    J("RPTTEST-R1", "RTO", null, D, 5),
    J("RPTTEST-R1", "RTO", "RTO_TO_MANUAL_DISPATCH", D2, 8, { prev: "RTO" }),
    J("RPTTEST-R1", "RTO", "RTO_TO_NEW_ORDER_CREATED", D3, 9, { prev: "RTO" }),
    J("RPTTEST-R2", "RTO", null, D, 5),
    // deleted transition: NDR base counts, but the NDR_TO_DELIVERED is suppressed
    J("RPTTEST-DEL", "NDR", null, D, 5), J("RPTTEST-DEL", "DELIVERED", "NDR_TO_DELIVERED", D, 8, { prev: "NDR" })
  ];
  const { error } = await s.from("order_journey_logs").insert(rows);
  if (error) throw error;
  await s.from("deleted_journey_events").insert({
    order_id_clean: "RPTTEST-DEL", event_date: D, event_type: "DELIVERED", transition_code: "NDR_TO_DELIVERED",
    original_payload: {}, deleted_by_name: "QA", delete_reason: "test suppression"
  });

  const reportRows = [
    {
      order_id_clean: "RPTTEST-JO1",
      order_id: "#RPTTEST-JO1",
      order_date: `${D}T00:00:00Z`,
      order_date_ist: D,
      payment_group: "PREPAID",
      current_is_cancelled: false,
      current_is_rto: false,
      current_is_delivered: true,
      current_final_status: "DELIVERED",
      current_status: "DELIVERED",
      journey_ofd: true,
      journey_ndr1: false,
      journey_ndr2: false,
      journey_ndr3: false,
      journey_ndr4: false,
      journey_ofd_to_ndr: false,
      journey_rto: false,
      journey_delivered: true,
      journey_rto_manual_dispatch: false,
      journey_rto_new_order_created: false,
      journey_rto_recovery: false,
      journey_resolved: true,
      journey_event_count: 2,
      ofd_date: D,
      ofd_ts: `${D}T05:00:00Z`
    },
    {
      order_id_clean: "RPTTEST-JO2",
      order_id: "#RPTTEST-JO2",
      order_date: `${D}T00:00:00Z`,
      order_date_ist: D,
      payment_group: "PREPAID",
      current_is_cancelled: false,
      current_is_rto: false,
      current_is_delivered: false,
      current_final_status: "IN TRANSIT",
      current_status: "OFD",
      journey_ofd: true,
      journey_ndr1: false,
      journey_ndr2: false,
      journey_ndr3: false,
      journey_ndr4: false,
      journey_ofd_to_ndr: false,
      journey_rto: false,
      journey_delivered: false,
      journey_rto_manual_dispatch: false,
      journey_rto_new_order_created: false,
      journey_rto_recovery: false,
      journey_resolved: false,
      journey_event_count: 1,
      ofd_date: D,
      ofd_ts: `${D}T06:00:00Z`
    },
    {
      order_id_clean: "RPTTEST-JO3",
      order_id: "#RPTTEST-JO3",
      order_date: `${D}T00:00:00Z`,
      order_date_ist: D,
      payment_group: "PREPAID",
      current_is_cancelled: false,
      current_is_rto: true,
      current_is_delivered: false,
      current_final_status: "RTO",
      current_status: "RTO",
      journey_ofd: true,
      journey_ndr1: false,
      journey_ndr2: false,
      journey_ndr3: false,
      journey_ndr4: false,
      journey_ofd_to_ndr: false,
      journey_rto: true,
      journey_delivered: false,
      journey_rto_manual_dispatch: false,
      journey_rto_new_order_created: false,
      journey_rto_recovery: false,
      journey_resolved: false,
      journey_event_count: 2,
      ofd_date: D,
      ofd_ts: `${D}T07:00:00Z`
    }
  ];
  const { error: reportError } = await s.from("report_order_facts").upsert(reportRows, { onConflict: "order_id_clean" });
  if (reportError) throw reportError;
}

async function cleanup() {
  await s.from("order_journey_logs").delete().like("order_id_clean", "RPTTEST%");
  await s.from("order_logs").delete().like("order_id_clean", "RPTTEST%");
  await s.from("deleted_journey_events").delete().like("order_id_clean", "RPTTEST%");
  await s.from("report_order_facts").delete().like("order_id_clean", "RPTTEST%");
  for (const id of tmpUsers) await s.from("employee_users").delete().eq("id", id);
}

// ---- NDR export logic test via a fake supabase (covers snapshot columns) ----
function fakeSupabase(logRows, masterRows) {
  return {
    from(table) {
      if (table === "order_logs") {
        return { select: () => Promise.resolve({ data: logRows, error: null }) };
      }
      return { select: () => ({ in: () => Promise.resolve({ data: masterRows, error: null }) }) };
    }
  };
}

async function run() {
  await cleanup();
  await seed();
  const app = require("./../server.js");
  const server = await new Promise(r => { const srv = http.createServer(app); srv.listen(PORT, () => r(srv)); });

  try {
    // ===== Permissions =====
    console.log("\n[Permissions]");
    const noReport = await createUser("OPS", "VIEW"); // will flip to no-report below
    // Make a genuinely no-report user by direct update to an invalid->blocked value is not allowed; use VIEW vs FULL.
    const viewUser = await createUser("CS", "VIEW");
    const fullUser = await createUser("OPS", "FULL");

    let r = await req("GET", `/api/reports/operations?range=today`, viewUser);
    check("VIEW can read operations (200)", r.status === 200, r.status);
    r = await req("GET", `/api/reports/ndr-work-export?date=${D}`, viewUser);
    check("VIEW cannot export (403)", r.status === 403, r.status);
    r = await req("GET", `/api/reports/ndr-work-export?date=${D}`, fullUser);
    check("FULL can export (200)", r.status === 200, r.status);

    // ===== Validation =====
    console.log("\n[Validation]");
    r = await req("GET", `/api/reports/operations?range=custom&from=2031-03-12&to=2031-03-10`, ADMIN_ID);
    check("from > to rejected (400)", r.status === 400, r.status);
    r = await req("GET", `/api/reports/operations?range=custom`, ADMIN_ID);
    check("custom without dates rejected (400)", r.status === 400, r.status);
    r = await req("GET", `/api/reports/operations?range=today&agent=not-a-uuid`, ADMIN_ID);
    check("invalid agent rejected (400)", r.status === 400, r.status);

    // ===== KPI correctness (ALL agents) =====
    console.log("\n[KPI correctness]");
    r = await req("GET", `/api/reports/operations?range=custom&from=${D}&to=${D3}&agent=ALL`, ADMIN_ID);
    const rep = r.json.report;
    const sm = rep.summary, tr = rep.transitions;
    check("Total NDR = 4 distinct", sm.totalNdr === 4, sm.totalNdr);
    check("Total OFD = 2 distinct", sm.totalOfd === 2, sm.totalOfd);
    check("Total RTO = 2 distinct", sm.totalRto === 2, sm.totalRto);
    check("NDR→Delivered orders = 1 (deleted excluded)", tr.NDR_TO_DELIVERED.orders === 1, tr.NDR_TO_DELIVERED.orders);
    check("NDR→Delivered % uses Total NDR (25)", tr.NDR_TO_DELIVERED.pct === 25, tr.NDR_TO_DELIVERED.pct);
    check("NDR→RTO % = 25", tr.NDR_TO_RTO.pct === 25, tr.NDR_TO_RTO.pct);
    check("OFD→Delivered % uses Total OFD (50)", tr.OFD_TO_DELIVERED.pct === 50, tr.OFD_TO_DELIVERED.pct);
    check("RTO Recovery counts order once (1)", sm.rtoRecovery.orders === 1, sm.rtoRecovery.orders);
    check("RTO Recovery % = 50", sm.rtoRecovery.pct === 50, sm.rtoRecovery.pct);
    check("deleted NDR_TO_DELIVERED not in recent", !(rep.recentTransitions || []).some(x => x.orderId.includes("RPTTEST-DEL")));

    // ===== OFD cohort outcome reconciliation =====
    console.log("\n[OFD cohort outcome reconciliation]");
    r = await req("GET", `/api/reports/ofd-ndr-rto?range=custom&from=${D}&to=${D}&agent=ALL`, ADMIN_ID);
    check("OFD journey report returns 200", r.status === 200, r.status);
    const journey = r.json.report;
    const journeySummary = journey.summary || {};
    check("journey OFD total = 3", journeySummary.ofdOrders === 3, journeySummary.ofdOrders);
    check("journey Delivered total = 1", journeySummary.deliveredOrders === 1, journeySummary.deliveredOrders);
    check("journey NDR total only counts actual NDR outcomes = 0", journeySummary.ndrOrders === 0, journeySummary.ndrOrders);
    check("journey RTO total = 1", journeySummary.rtoOrders === 1, journeySummary.rtoOrders);
    check("journey Current OFD summary = 1", journeySummary.currentOfdOrders === 1, journeySummary.currentOfdOrders);
    check("journey OFD->NDR uses actual NDR signal", journeySummary.ofdToNdrOrders === 0, journeySummary.ofdToNdrOrders);
    check("journey OFD->RTO total = 1", journeySummary.ofdToRtoOrders === 1, journeySummary.ofdToRtoOrders);
    check("journey percentages expose open OFD separately", journeySummary.ofdDeliveredPct === 33.33 && journeySummary.ofdToNdrPct === 0 && journeySummary.ofdToRtoPct === 33.33 && journeySummary.currentOfdPct === 33.33, JSON.stringify({
      ofdDeliveredPct: journeySummary.ofdDeliveredPct,
      ofdToNdrPct: journeySummary.ofdToNdrPct,
      ofdToRtoPct: journeySummary.ofdToRtoPct,
      currentOfdPct: journeySummary.currentOfdPct
    }));

    r = await req("GET", `/api/team-performance/dashboard?start_date=${D}&end_date=${D}`, ADMIN_ID);
    check("team performance dashboard returns 200", r.status === 200, r.status);
    const ofdSummary = r.json.report?.ofd_summary || {};
    check("team OFD->Delivered total = 1", ofdSummary.ofd_to_delivered_orders === 1, ofdSummary.ofd_to_delivered_orders);
    check("team OFD->NDR total only counts actual NDR = 0", ofdSummary.ofd_to_ndr_orders === 0, ofdSummary.ofd_to_ndr_orders);
    check("team OFD->RTO total = 1", ofdSummary.ofd_to_rto_orders === 1, ofdSummary.ofd_to_rto_orders);
    check("team OFD percentages exclude open OFD from NDR", ofdSummary.ofd_to_delivered_pct === 33.33 && ofdSummary.ofd_to_ndr_pct === 0 && ofdSummary.ofd_to_rto_pct === 33.33, JSON.stringify({
      ofd_to_delivered_pct: ofdSummary.ofd_to_delivered_pct,
      ofd_to_ndr_pct: ofdSummary.ofd_to_ndr_pct,
      ofd_to_rto_pct: ofdSummary.ofd_to_rto_pct
    }));

    // ===== Zero denominator (empty range) =====
    console.log("\n[Zero denominator]");
    r = await req("GET", `/api/reports/operations?range=custom&from=2031-12-01&to=2031-12-01`, ADMIN_ID);
    check("empty range returns 200", r.status === 200, r.status);
    check("empty range totals 0", r.json.report.summary.totalNdr === 0 && r.json.report.summary.totalRto === 0);
    check("empty range recovery pct 0 (no error)", r.json.report.summary.rtoRecovery.pct === 0);
    check("empty range transition pct 0", r.json.report.transitions.NDR_TO_DELIVERED.pct === 0);

    // ===== Agent attribution + filter =====
    console.log("\n[Agent attribution + filter]");
    const empId = await createUser("OPS", "VIEW");
    const empName = (await s.from("employee_users").select("employee_name").eq("id", empId).single()).data.employee_name;
    // A human action on N2 before its transition -> attributes N2 events to this employee.
    await s.from("order_logs").insert({
      order_id_clean: "RPTTEST-N2", action_section: "NDR", field_name: "cs_remarks",
      new_value: "REATTEMPT", agent_name: empName, action_id: require("crypto").randomUUID(),
      created_at: `${D}T04:00:00`
    });
    r = await req("GET", `/api/reports/operations?range=custom&from=${D}&to=${D}&agent=${empId}`, ADMIN_ID);
    const ar = r.json.report;
    check("agent filter by UUID: Total NDR = 1 (only N2)", ar.summary.totalNdr === 1, ar.summary.totalNdr);
    check("agent filter by UUID: NDR→Delivered = 1", ar.transitions.NDR_TO_DELIVERED.orders === 1, ar.transitions.NDR_TO_DELIVERED.orders);
    r = await req("GET", `/api/reports/operations?range=custom&from=${D}&to=${D}&agent=UNASSIGNED`, ADMIN_ID);
    check("UNASSIGNED excludes attributed N2 (Total NDR = 3)", r.json.report.summary.totalNdr === 3, r.json.report.summary.totalNdr);

    // ===== NDR export logic (fake supabase: snapshots, grouping, combine) =====
    console.log("\n[NDR export logic]");
    const aid1 = "a1", aid2 = "a2";
    const fakeLogs = [
      // order X: two actions same day, multiple fields each -> ONE row, combined remarks/notes
      { id: 1, order_id_clean: "X", action_id: aid1, field_name: "cs_remarks", new_value: "REATTEMPT", agent_name: "A", agent_user_id: null, created_at: "2031-03-10T05:00:00", queue_type: "NDR", status_at_action: "NDR 2", awb_at_action: "9990001112" },
      { id: 2, order_id_clean: "X", action_id: aid1, field_name: "cs_notes", new_value: "Customer unavailable", agent_name: "A", created_at: "2031-03-10T05:00:00", queue_type: "NDR", status_at_action: "NDR 2", awb_at_action: "9990001112" },
      { id: 3, order_id_clean: "X", action_id: aid2, field_name: "cs_remarks", new_value: "CUSTOMER REQUESTED TOMORROW", agent_name: "A", created_at: "2031-03-10T07:00:00", queue_type: "NDR", status_at_action: "NDR 3", awb_at_action: "9990001112" },
      { id: 4, order_id_clean: "X", action_id: aid2, field_name: "cs_remarks", new_value: "REATTEMPT", agent_name: "A", created_at: "2031-03-10T07:00:00", queue_type: "NDR", status_at_action: "NDR 3", awb_at_action: "9990001112" }, // duplicate remark -> deduped
      // order Y: OFD queue -> excluded from NDR report
      { id: 5, order_id_clean: "Y", action_id: "a3", field_name: "ops_remarks", new_value: "DELIVERED", agent_name: "A", created_at: "2031-03-10T05:00:00", queue_type: "OFD", status_at_action: "OFD", awb_at_action: "777" },
      // different day -> excluded
      { id: 6, order_id_clean: "Z", action_id: "a4", field_name: "cs_remarks", new_value: "OLD", agent_name: "A", created_at: "2031-03-09T05:00:00", queue_type: "NDR", status_at_action: "NDR 1", awb_at_action: "555" }
    ];
    const masterRows = [{ order_id_clean: "X", order_id: "#X", awb: "9990001112", order_total: 1500 }];
    const recs = await eng.computeDailyNdrWork(fakeSupabase(fakeLogs, masterRows), { reportDate: "2031-03-10", agentMode: "ALL" });
    check("NDR export: one row per order on the day", recs.length === 1, recs.length);
    check("NDR export: combines remarks chronologically", recs[0].remarks === "REATTEMPT | CUSTOMER REQUESTED TOMORROW", recs[0].remarks);
    check("NDR export: dedups identical remarks", !recs[0].remarks.split(" | ").includes("REATTEMPT") || recs[0].remarks.split("REATTEMPT").length === 2, recs[0].remarks);
    check("NDR export: combines notes", recs[0].notes === "Customer unavailable", recs[0].notes);
    check("NDR export: latest status snapshot preserved (NDR 3)", recs[0].current_status === "NDR 3", recs[0].current_status);
    check("NDR export: OFD/other-day excluded", recs.length === 1);

    // ===== NDR export HTTP (real synthetic logs + grouping + delete) =====
    console.log("\n[NDR export HTTP]");
    await s.from("order_logs").delete().like("order_id_clean", "RPTTEST%"); // clear attribution log
    const A1 = require("crypto").randomUUID(), A2 = require("crypto").randomUUID();
    await s.from("order_logs").insert([
      { order_id_clean: "RPTTEST-N1", action_section: "NDR", field_name: "cs_remarks", new_value: "REATTEMPT", agent_name: "QA", action_id: A1, created_at: `${D}T05:00:00`, queue_type: "NDR", status_at_action: "NDR 2", awb_at_action: "51578310000001" },
      { order_id_clean: "RPTTEST-N1", action_section: "NDR", field_name: "cs_remarks", new_value: "CALL AGAIN", agent_name: "QA", action_id: A2, created_at: `${D}T07:00:00`, queue_type: "NDR", status_at_action: "NDR 2", awb_at_action: "51578310000001" }
    ]);
    r = await req("GET", `/api/reports/ndr-work-export?date=${D}&agent=ALL`, ADMIN_ID);
    check("export Content-Type is CSV", /text\/csv/.test(r.headers["content-type"] || ""), r.headers["content-type"]);
    check("export filename header correct", (r.headers["content-disposition"] || "").includes(`NDR_Work_Report_${D}.csv`));
    check("export starts with UTF-8 BOM", r.raw.charCodeAt(0) === 0xFEFF);
    const lines = r.raw.replace(/^﻿/, "").trim().split("\r\n");
    check("export header row exact", lines[0] === '"Date","Order ID","AWB","Current Status","Remarks","Notes"', lines[0]);
    check("export combines 2 actions into one order row", lines.length === 2, lines.join(" | ")); // header + 1 order
    check("export remarks combined REATTEMPT | CALL AGAIN", /REATTEMPT \| CALL AGAIN/.test(r.raw), r.raw);
    check("export status snapshot preserved (NDR 2)", /"NDR 2"/.test(r.raw), r.raw);
    check("export date is DD-MM-YYYY", /"10-03-2031"/.test(r.raw), r.raw.slice(0, 200));
    // Excel text formula ="..." survives CSV escaping as =""...""
    check("export AWB wrapped as text formula", r.raw.includes('=""51578310000001""'), r.raw.split("\r\n")[1]);

    // delete the actions -> they disappear from the report
    await s.from("order_logs").delete().like("order_id_clean", "RPTTEST%");
    r = await req("GET", `/api/reports/ndr-work-export?date=${D}&agent=ALL`, ADMIN_ID);
    const lines2 = r.raw.replace(/^﻿/, "").trim().split("\r\n");
    check("deleted actions disappear from export (header only)", lines2.length === 1 && lines2[0].startsWith('"Date"'), lines2.length);

    // no-result export still returns header
    r = await req("GET", `/api/reports/ndr-work-export?date=2031-12-25&agent=ALL`, ADMIN_ID);
    const lines3 = r.raw.replace(/^﻿/, "").trim().split("\r\n");
    check("no-result export: header only", lines3.length === 1 && lines3[0] === '"Date","Order ID","AWB","Current Status","Remarks","Notes"', lines3.join("|"));

  } finally {
    server.close();
    await cleanup();
    console.log(`\n==== RESULT: ${pass} passed, ${fail} failed ====`);
    process.exit(fail ? 1 : 0);
  }
}

run().catch(e => { console.error("FATAL", e); cleanup().finally(() => process.exit(2)); });
