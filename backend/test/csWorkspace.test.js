const test = require("node:test");
const assert = require("node:assert/strict");

const {
  buildCsActionPlan,
  getCsActionSummary,
  normalizeCsActionType
} = require("../services/csWorkspace");

test("normalizes CS action aliases", () => {
  assert.equal(normalizeCsActionType("lead replacement"), "LEAD_REPLACEMENT");
  assert.equal(normalizeCsActionType("Warehouse Debit Note Raised"), "WAREHOUSE_DEBIT_NOTE_RAISED");
  assert.equal(normalizeCsActionType("unknown"), "");
});

test("builds a plan for lead replacement", () => {
  const plan = buildCsActionPlan({
    actionType: "LEAD_REPLACEMENT",
    submitted: {
      lead_replacement_order_id: "LR-101",
      lead_replacement_notes: "Replacement created"
    },
    row: {},
    agentName: "Tester",
    agentUserId: "11111111-1111-4111-8111-111111111111",
    now: "2026-06-29T10:00:00.000Z"
  });

  assert.equal(plan.actionType, "LEAD_REPLACEMENT");
  assert.equal(plan.changes.length, 2);
  assert.equal(plan.masterPatch.cs_lead_replacement_order_id, "LR-101");
  assert.equal(plan.masterPatch.cs_lead_replacement_by, "Tester");
});

test("throws when required fields are missing", () => {
  assert.throws(() => buildCsActionPlan({
    actionType: "STORE_CREDIT_ISSUED",
    submitted: {
      store_credit_issued_amount: "100"
    },
    row: {},
    agentName: "Tester",
    agentUserId: "11111111-1111-4111-8111-111111111111"
  }), /Store Credit Approved By is required/);
});

test("summarizes the latest CS action", () => {
  const summary = getCsActionSummary({
    cs_lead_replacement_at: "2026-06-28T09:00:00.000Z",
    cs_lead_replacement_by: "A",
    cs_lead_replacement_order_id: "LR-1",
    cs_store_credit_issued_at: "2026-06-29T09:30:00.000Z",
    cs_store_credit_issued_by: "B",
    cs_store_credit_issued_amount: 200
  });

  assert.equal(summary.latestActionType, "STORE_CREDIT_ISSUED");
  assert.equal(summary.latestActionLabel, "Store Credit Issued");
  assert.equal(summary.latestActionBy, "B");
  assert.equal(summary.latestActionSummary, "₹200.00");
});
