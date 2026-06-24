const test = require("node:test");
const assert = require("node:assert/strict");

const {
  buildSyncSummary,
  extractChangedOrderIds,
  extractJsonMarker,
  extractNumericMarker,
} = require("../services/syncSummary");

test("extractJsonMarker reads the last matching marker", () => {
  const text = [
    "SYNCED_ORDER_IDS_JSON:[\"A1\"]",
    "noise",
    "SYNCED_ORDER_IDS_JSON:[\"B2\",\"C3\"]"
  ].join("\n");

  assert.deepEqual(extractJsonMarker(text, "SYNCED_ORDER_IDS_JSON:"), ["B2", "C3"]);
});

test("extractChangedOrderIds reads changed order marker", () => {
  assert.deepEqual(
    extractChangedOrderIds("CHANGED_ORDER_IDS_JSON:[\"1001\",\"1002\"]"),
    ["1001", "1002"]
  );
});

test("extractNumericMarker reads the last numeric marker", () => {
  const text = [
    "SYNC_COUNT_JSON:3",
    "noise",
    "SYNC_COUNT_JSON:7"
  ].join("\n");

  assert.equal(extractNumericMarker(text, "SYNC_COUNT_JSON:"), 7);
});

test("buildSyncSummary marks shopify ingestion complete when downstream processing fails", () => {
  const summary = buildSyncSummary("SHOPIFY_SYNC", [
    "SYNCED_ORDER_IDS_JSON:[\"1001\"]",
    "updateMasterOrders started",
    "update_master_orders failed. duplicate row"
  ].join("\n"));

  assert.equal(summary.syncCompleted, true);
  assert.equal(summary.syncFailed, false);
  assert.equal(summary.functionFailed, true);
  assert.equal(summary.processingFailed, true);
});

test("buildSyncSummary marks shipment import complete when function fails later", () => {
  const summary = buildSyncSummary("DELHIVERY_SHIPMENT", [
    "Delhivery shipment synced: 12 rows",
    "updateMasterOrders started",
    "updateOrderJourneyLogs failed: timeout"
  ].join("\n"));

  assert.equal(summary.syncCompleted, true);
  assert.equal(summary.syncFailed, false);
  assert.equal(summary.functionFailed, true);
});

test("buildSyncSummary treats skipped downstream work as completed", () => {
  const summary = buildSyncSummary("SHOPIFY_SYNC", [
    "SYNCED_ORDER_IDS_JSON:[]",
    "No Shopify orders found in the selected window. Skipping updateMasterOrders."
  ].join("\n"));

  assert.equal(summary.syncCompleted, true);
  assert.equal(summary.functionCompleted, true);
  assert.equal(summary.functionFailed, false);
});

test("buildSyncSummary reads explicit count markers for Ozontel uploads", () => {
  const summary = buildSyncSummary("OZONTEL_AGENT_CALL_SUMMARY", [
    "Ozontel agent call summary synced: 5 rows",
    "SYNC_COUNT_JSON:5",
    "Sync completed."
  ].join("\n"));

  assert.equal(summary.syncCompleted, true);
  assert.equal(summary.syncCount, 5);
  assert.equal(summary.syncFailed, false);
});

test("buildSyncSummary keeps zero-count Ozontel uploads as successful", () => {
  const summary = buildSyncSummary("OZONTEL_AGENT_CALL_SUMMARY", [
    "Ozontel agent call summary synced: 0 rows",
    "SYNC_COUNT_JSON:0",
    "Sync completed."
  ].join("\n"));

  assert.equal(summary.syncCompleted, true);
  assert.equal(summary.syncCount, 0);
  assert.equal(summary.syncFailed, false);
});

test("buildSyncSummary parses standalone upload counts without explicit markers", () => {
  assert.equal(
    buildSyncSummary("KWIKENGAGE_AGENT_REPORT", "Kwikengage agent report synced: 11 rows\nSync completed.").syncCount,
    11
  );
  assert.equal(
    buildSyncSummary("KWIKENGAGE_CSAT_REPORT", "Kwikengage CSAT synced: 6 rows\nSync completed.").syncCount,
    6
  );
  assert.equal(
    buildSyncSummary("AGENT_LOGIN_DETAILS", "Ozontel agent login details synced: 4 rows\nSync completed.").syncCount,
    4
  );
});
