// DOM/behaviour test for public/work.html using jsdom (no browser).
// Verifies the agent-dropdown removal, identity blocks, role visibility,
// and the redesigned delete modal (a11y, default journey selection, controls,
// dynamic button label). jsdom does not do CSS layout, so this covers
// structure + logic, not pixel rendering.
const fs = require("fs");
const path = require("path");
const { JSDOM } = require("jsdom");

const frontendDir = path.join(__dirname, "..", "..", "frontend");
const workHtml = fs.readFileSync(path.join(frontendDir, "work.html"), "utf8");
const premiumUxJs = fs.readFileSync(path.join(frontendDir, "js", "premium-ux.js"), "utf8");
const helpersJs = fs.readFileSync(path.join(frontendDir, "js", "helpers.js"), "utf8");
const html = workHtml
  .replace(
    /<script src="\.\/js\/premium-ux\.js\?v=\d+"><\/script>/,
    `<script>${premiumUxJs}</script>`
  )
  .replace(
    /<script src="\.\/js\/helpers\.js\?v=\d+"><\/script>/,
    `<script>${helpersJs}</script>`
  );
let pass = 0, fail = 0;
function check(name, cond, detail) {
  if (cond) { pass++; console.log(`  PASS  ${name}`); }
  else { fail++; console.log(`  FAIL  ${name}${detail !== undefined ? ` -> ${detail}` : ""}`); }
}
const delay = ms => new Promise(r => setTimeout(r, ms));
async function waitFor(fn, timeout = 2000) {
  const start = Date.now();
  while (Date.now() - start < timeout) { if (fn()) return true; await delay(15); }
  return false;
}

const ACTION_ID = "11111111-2222-3333-4444-555555555555";

function makeRow(overrides = {}) {
  return {
    order: "52055", order_id_clean: "52055", name: "Test Customer", phone: "9990001112",
    status: "NDR 2", awb: "ABC123", courier: "DELHIVERY", city: "HYDERABAD", state: "Telangana",
    pincode: "500064", order_total: 1548, payment: "COD", pickupDate: "04-06-2026",
    lastActionAt: "2026-06-08T07:00:00", transitionTags: [], transitDays: 4,
    csRemarks: "REATTEMPT", csNote: "sds", opsRemarks: "", opsNote: "",
    csUpdatedAt: "2026-06-08T07:54:41", opsUpdatedAt: null,
    rtoAwb: "", rtoManualDispatchDate: "", rtoCourierPartner: "",
    hadPreviousNdr: false, ndrToRto: false,
    ...overrides
  };
}

function makeLogs() {
  return [
    { id: 1, action_id: ACTION_ID, order_id_clean: "52055", action_section: "CS", field_name: "cs_remarks", old_value: "", new_value: "REATTEMPT", agent_name: "Abhradeep Roy", created_at: "2026-06-08T07:54:41" },
    { id: 2, action_id: ACTION_ID, order_id_clean: "52055", action_section: "CS", field_name: "cs_notes", old_value: "", new_value: "sds", agent_name: "Abhradeep Roy", created_at: "2026-06-08T07:54:41" }
  ];
}

function makeJourney() {
  // One linked manual record + several automatic courier records.
  return [
    { id: 10, order_id_clean: "52055", event_type: "RTO", transition_code: "RTO_TO_MANUAL_DISPATCH", transition_source: "MANUAL_WORKSPACE", source_action_id: ACTION_ID, event_date: "2026-06-08", transition_at: "2026-06-08T07:55:00", created_at: "2026-06-08T07:55:00" },
    { id: 11, order_id_clean: "52055", event_type: "NDR", transition_code: null, transition_source: null, source_action_id: null, event_date: "2026-06-07", transition_at: null, created_at: "2026-06-07T05:00:00" },
    { id: 12, order_id_clean: "52055", event_type: "DELIVERED", transition_code: null, transition_source: null, source_action_id: null, event_date: "2026-06-06", transition_at: null, created_at: "2026-06-06T05:00:00" },
    { id: 13, order_id_clean: "52055", event_type: "OFD", transition_code: "OFD_TO_NDR", transition_source: null, source_action_id: null, event_date: "2026-06-05", transition_at: null, created_at: "2026-06-05T05:00:00" }
  ];
}

function buildDom(user, { captureDelete, rows = [makeRow()] } = {}) {
  const deleteCalls = [];
  const fetchStub = async (url, opts = {}) => {
    const u = String(url);
    const method = (opts.method || "GET").toUpperCase();
    let body;
    if (u.includes("/api/auth/me")) body = { success: true, user };
    else if (u.includes("/api/workspace/orders")) {
      const request = new URL(u, "http://localhost");
      let responseRows = rows;
      const payment = request.searchParams.get("payment") || "ALL";
      if (payment !== "ALL") {
        responseRows = responseRows.filter(row => String(row.payment || "").toUpperCase() === payment);
      }
      if (request.searchParams.get("type") === "RTO") {
        responseRows = rows.filter(row => {
          const status = String(row.status || "").toUpperCase().replaceAll("_", " ");
          const isReturning = status.includes("IN TRANSIT") || status.includes("RETURNING");
          return isReturning;
        });
      }
      body = { success: true, data: responseRows, page: 1, pageSize: 50, totalPages: 1, totalCount: responseRows.length, stats: {} };
    }
    else if (u.includes("/api/workspace/logs/")) body = { success: true, data: makeLogs(), journey: makeJourney() };
    else if (u.includes("/api/workspace/actions/") && method === "DELETE") {
      deleteCalls.push({ url: u, body: JSON.parse(opts.body || "{}") });
      body = { success: true, result: { deleted_order_log_rows: 2, deleted_journey_log_rows: 1 } };
    } else body = { success: true };
    return { ok: true, status: 200, json: async () => body };
  };

  const dom = new JSDOM(html, {
    runScripts: "dangerously",
    pretendToBeVisual: true,
    beforeParse(window) {
      window.fetch = fetchStub;
      window.requestAnimationFrame = cb => setTimeout(() => cb(Date.now()), 0);
      window.scrollTo = () => {};
      window.HTMLElement.prototype.scrollIntoView = () => {};
    }
  });
  return { dom, deleteCalls };
}

async function run() {
  const adminUser = { employeeName: "Abhradeep Roy", userRole: "ADMIN", workspacePermission: "EDIT", reportPermission: "FULL", uploadPortalAccess: true, userManagementAccess: true, remarkDeleteAccess: true, designation: "Head" };

  // ===== ADMIN: identity + removal + modal =====
  console.log("\n[ADMIN] identity, dropdown removal, modal flow");
  const { dom, deleteCalls } = buildDom(adminUser);
  const doc = dom.window.document;
  await waitFor(() => doc.querySelector(".order-card"));

  check("no #csAgent dropdown", doc.getElementById("csAgent") === null);
  check("no #opsAgent dropdown", doc.getElementById("opsAgent") === null);
  check("CS section visible", doc.getElementById("csSection").style.display === "block");
  check("OPS section visible", doc.getElementById("opsSection").style.display === "block");

  const csId = doc.getElementById("csIdentity");
  check("CS identity avatar initials = AR", csId.querySelector(".identity-avatar")?.textContent === "AR", csId.querySelector(".identity-avatar")?.textContent);
  check("CS identity name shown once", (csId.textContent.match(/Abhradeep Roy/g) || []).length === 1);
  check("CS identity role shows ADMIN", /ADMIN/.test(csId.querySelector(".identity-role")?.textContent || ""));
  check("no View Only badge for EDIT user", !csId.querySelector(".identity-badge"));
  check("OPS identity present", !!doc.getElementById("opsIdentity").querySelector(".identity-name"));

  // open detail + history
  doc.querySelector(".order-card").dispatchEvent(new dom.window.Event("click", { bubbles: true }));
  await waitFor(() => doc.querySelector(".delete-action-btn"));
  check("delete button visible for ADMIN w/ remarkDeleteAccess", !!doc.querySelector(".delete-action-btn"));
  check(
    "NDR remark dropdown includes Claimed From Courier",
    [...doc.getElementById("csRemarks").options].some(option => option.value === "CLAIMED FROM COURIER")
  );
  check(
    "NDR remark filter includes Claimed From Courier",
    [...doc.querySelectorAll("#remarkFilterPanel input[type='checkbox']")].some(input => input.value === "CLAIMED FROM COURIER")
  );

  // open modal
  doc.querySelector(".delete-action-btn").dispatchEvent(new dom.window.Event("click", { bubbles: true }));
  await waitFor(() => doc.getElementById("deleteModalBackdrop").classList.contains("show"));
  const modal = doc.querySelector(".delete-modal");
  check("modal role=dialog", modal.getAttribute("role") === "dialog");
  check("modal aria-modal=true", modal.getAttribute("aria-modal") === "true");
  check("modal aria-labelledby points to title", modal.getAttribute("aria-labelledby") === "deleteModalTitle" && !!doc.getElementById("deleteModalTitle"));

  // summary
  const summary = doc.getElementById("deleteActionSummary");
  check("summary shows Order ID 52055", /52055/.test(summary.textContent));
  check("summary shows field change Remarks -> REATTEMPT", /Remarks/.test(summary.textContent) && /REATTEMPT/.test(summary.textContent));

  // journey cards
  const cards = [...doc.querySelectorAll(".journey-card")];
  check("4 journey cards rendered", cards.length === 4, cards.length);
  const boxes = [...doc.querySelectorAll("#deleteJourneyOptions input[type='checkbox']")];
  const checkedIds = boxes.filter(b => b.checked).map(b => b.value);
  check("only linked record checked by default", checkedIds.length === 1 && checkedIds[0] === "10", JSON.stringify(checkedIds));
  check("automatic courier records unchecked", boxes.filter(b => b.dataset.linked === "0").every(b => !b.checked));
  check("selected count = 1", doc.getElementById("journeySelectedCount").textContent === "1");
  check("linked card shows 'Linked to this action'", /Linked to this action/.test(cards[0].textContent));
  check("friendly transition label rendered (no raw RTO_TO_)", /Manual Dispatch/.test(cards[0].textContent) && !/RTO_TO_/.test(cards[0].textContent));
  check("date formatted '08 Jun 2026'", /08 Jun 2026/.test(cards[0].textContent), cards[0].querySelector(".journey-date")?.textContent);
  check("manual source labelled 'Manual'", /Manual/.test(cards[0].querySelector(".journey-meta-row").textContent));
  check("system source labelled 'System'", /System/.test(cards[1].querySelector(".journey-meta-row").textContent));

  // dynamic button label
  const confirmBtn = doc.getElementById("confirmDeleteBtn");
  check("button label reflects 1 journey record", confirmBtn.textContent === "Delete Action + 1 Journey Record", confirmBtn.textContent);

  // select an extra (a 2nd record) -> label plural
  boxes[1].checked = true;
  boxes[1].dispatchEvent(new dom.window.Event("change", { bubbles: true }));
  check("button label pluralizes at 2", confirmBtn.textContent === "Delete Action + 2 Journey Records", confirmBtn.textContent);

  // clear selection
  doc.getElementById("journeyClearBtn").dispatchEvent(new dom.window.Event("click", { bubbles: true }));
  check("clear selection -> count 0", doc.getElementById("journeySelectedCount").textContent === "0");
  check("button label -> Delete Saved Action", confirmBtn.textContent === "Delete Saved Action", confirmBtn.textContent);

  // select linked records control
  doc.getElementById("journeySelectLinkedBtn").dispatchEvent(new dom.window.Event("click", { bubbles: true }));
  check("select-linked re-checks only linked", doc.getElementById("journeySelectedCount").textContent === "1");

  // reason validation: short reason must NOT fire delete
  const reason = doc.getElementById("deleteReason");
  reason.value = "bad";
  reason.dispatchEvent(new dom.window.Event("input", { bubbles: true }));
  check("reason counter updates", doc.getElementById("deleteReasonCount").textContent === "3");
  confirmBtn.dispatchEvent(new dom.window.Event("click", { bubbles: true }));
  await delay(40);
  check("short reason blocks deletion (no DELETE call)", deleteCalls.length === 0, deleteCalls.length);
  check("invalid class set on reason", reason.classList.contains("invalid"));

  // whitespace-only reason also blocked
  reason.value = "          ";
  reason.dispatchEvent(new dom.window.Event("input", { bubbles: true }));
  confirmBtn.dispatchEvent(new dom.window.Event("click", { bubbles: true }));
  await delay(40);
  check("whitespace-only reason blocked", deleteCalls.length === 0);

  // valid reason -> deletion fires with selected journey id
  reason.value = "Wrong remark entered by agent";
  reason.dispatchEvent(new dom.window.Event("input", { bubbles: true }));
  confirmBtn.dispatchEvent(new dom.window.Event("click", { bubbles: true }));
  await waitFor(() => deleteCalls.length > 0);
  check("valid reason fires one DELETE", deleteCalls.length === 1, deleteCalls.length);
  check("DELETE body carries reason", deleteCalls[0]?.body?.reason === "Wrong remark entered by agent");
  check("DELETE body carries linked journey id 10", JSON.stringify(deleteCalls[0]?.body?.journey_log_ids) === "[10]", JSON.stringify(deleteCalls[0]?.body?.journey_log_ids));
  await waitFor(() => !doc.getElementById("deleteModalBackdrop").classList.contains("show"));
  check("modal closes after successful deletion", !doc.getElementById("deleteModalBackdrop").classList.contains("show"));

  // Escape closes modal (reopen first)
  await waitFor(() => doc.querySelector(".delete-action-btn"));
  doc.querySelector(".delete-action-btn").dispatchEvent(new dom.window.Event("click", { bubbles: true }));
  await waitFor(() => doc.getElementById("deleteModalBackdrop").classList.contains("show"));
  doc.dispatchEvent(new dom.window.KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
  check("Escape closes modal", !doc.getElementById("deleteModalBackdrop").classList.contains("show"));
  dom.window.close();

  // ===== CS user =====
  console.log("\n[CS] section visibility + identity");
  {
    const csUser = { employeeName: "Anwesha Roy", userRole: "CS", workspacePermission: "EDIT", reportPermission: "VIEW", uploadPortalAccess: false, userManagementAccess: false, remarkDeleteAccess: false, designation: "CS" };
    const { dom: d } = buildDom(csUser);
    const dc = d.window.document;
    await waitFor(() => dc.querySelector(".order-card"));
    check("CS sees CS section", dc.getElementById("csSection").style.display === "block");
    check("CS does NOT see OPS section", dc.getElementById("opsSection").style.display === "none");
    check("CS identity initials AR", dc.getElementById("csIdentity").querySelector(".identity-avatar").textContent === "AR");
    check("CS identity role CS", /\bCS\b/.test(dc.getElementById("csIdentity").querySelector(".identity-role").textContent));
    d.window.close();
  }

  // ===== OPS user =====
  console.log("\n[OPS] section visibility");
  {
    const opsUser = { employeeName: "Sujit Das", userRole: "OPS", workspacePermission: "EDIT", reportPermission: "VIEW", uploadPortalAccess: false, userManagementAccess: false, remarkDeleteAccess: false, designation: "OPS" };
    const { dom: d } = buildDom(opsUser);
    const dc = d.window.document;
    await waitFor(() => dc.querySelector(".order-card"));
    check("OPS does NOT see CS section", dc.getElementById("csSection").style.display === "none");
    check("OPS sees OPS section", dc.getElementById("opsSection").style.display === "block");
    check("OPS identity present", dc.getElementById("opsIdentity").querySelector(".identity-name").textContent === "Sujit Das");
    d.window.close();
  }

  // ===== Tab-specific remark scope =====
  console.log("\n[TABS] NDR-only remark scope");
  {
    const { dom: d } = buildDom(adminUser);
    const dc = d.window.document;
    await waitFor(() => dc.querySelector(".order-card"));
    dc.querySelector(".order-card").dispatchEvent(new d.window.Event("click", { bubbles: true }));
    await waitFor(() => dc.getElementById("csRemarks").options.length > 1);

    const hasNdrRemark = () => [...dc.getElementById("csRemarks").options].some(option => option.value === "CLAIMED FROM COURIER");
    check("NDR tab shows Claimed From Courier", hasNdrRemark());

    dc.querySelector('.tab-btn[data-type="OFD"]').dispatchEvent(new d.window.Event("click", { bubbles: true }));
    await waitFor(() => !hasNdrRemark());
    check("OFD tab hides Claimed From Courier", !hasNdrRemark());
    check(
      "OFD remark filter hides Claimed From Courier",
      ![...dc.querySelectorAll("#remarkFilterPanel input[type='checkbox']")].some(input => input.value === "CLAIMED FROM COURIER")
    );
    await delay(50);
    d.window.close();
  }

  // ===== RTO transit filter =====
  console.log("\n[RTO] in-transit filter");
  {
    const rtoRows = [
      makeRow({ order: "RTO-DELIVERED", order_id_clean: "RTO-DELIVERED", status: "RTO", transitDays: 99 }),
      makeRow({ order: "RTO-IN-TRANSIT", order_id_clean: "RTO-IN-TRANSIT", status: "RTO In Transit", transitDays: 8 }),
      makeRow({ order: "RTO-DELIVERED-PREPAID", order_id_clean: "RTO-DELIVERED-PREPAID", status: "RTO", payment: "PREPAID", transitDays: 99 })
    ];
    const { dom: d } = buildDom(adminUser, { rows: rtoRows });
    const dc = d.window.document;
    await waitFor(() => dc.querySelector(".order-card"));
    dc.querySelector('.tab-btn[data-type="RTO"]').dispatchEvent(new d.window.Event("click", { bubbles: true }));
    await waitFor(() => dc.querySelectorAll(".order-card").length === 1);
    await delay(100);
    const transitLabels = [...dc.querySelectorAll(".transit-line")].map(el => el.textContent.trim());
    check("All Transit shows only RTO In Transit", transitLabels.length === 1 && transitLabels[0].includes("In transit for 8 days"), JSON.stringify(transitLabels));
    dc.querySelector("#paymentFilter").value = "COD";
    dc.querySelector("#paymentFilter").dispatchEvent(new d.window.Event("change", { bubbles: true }));
    await delay(100);
    check("COD + All Transit stays payment-filtered", dc.querySelector(".order-top strong")?.textContent.includes("RTO-IN-TRANSIT"));
    d.window.close();
  }

  // ===== View-only user =====
  console.log("\n[VIEW-ONLY] badge + disabled controls");
  {
    const voUser = { employeeName: "Read Only", userRole: "ADMIN", workspacePermission: "VIEW", reportPermission: "VIEW", uploadPortalAccess: false, userManagementAccess: false, remarkDeleteAccess: false, designation: "Auditor" };
    const { dom: d } = buildDom(voUser);
    const dc = d.window.document;
    await waitFor(() => dc.querySelector(".order-card"));
    const id = dc.getElementById("csIdentity");
    check("View Only badge shown", !!id.querySelector(".identity-badge") && /View Only/.test(id.textContent));
    check("identity block flagged view-only", id.classList.contains("view-only"));
    check("save button hidden for view-only", dc.getElementById("saveBtn").style.display === "none");
    check("fields disabled for view-only", dc.getElementById("csRemarks").disabled === true);
    d.window.close();
  }

  console.log(`\n==== RESULT: ${pass} passed, ${fail} failed ====`);
  process.exit(fail ? 1 : 0);
}

run().catch(e => { console.error("FATAL", e); process.exit(2); });
