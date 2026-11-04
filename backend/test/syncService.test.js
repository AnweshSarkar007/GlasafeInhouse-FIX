const test = require("node:test");
const assert = require("node:assert/strict");

const {
  SYNC_STATUS_SOURCES,
  buildSyncSummary,
  extractChangedOrderIds,
  extractJsonMarker,
  extractNumericMarker,
  loadSyncStatuses
} = require("../services/syncService");

test("sync status uses each source table's authoritative timestamp", () => {
  const bySource = Object.fromEntries(
    SYNC_STATUS_SOURCES.map(config => [config.source, config])
  );

  assert.deepEqual(bySource.SHOPIFY_SYNC, {
    source: "SHOPIFY_SYNC",
    table: "shopify",
    column: "synced_at"
  });
  assert.equal(bySource.KWIKENGAGE_AGENT_REPORT.column, "agent_report_imported_at");
  assert.deepEqual(bySource.SHADOWFAX_SHIPMENT, {
    source: "SHADOWFAX_SHIPMENT",
    table: "shadowfax",
    column: "synced_at"
  });
  assert.equal(bySource.OZONTEL_AGENT_CALL_SUMMARY.column, "imported_at");
  assert.equal(bySource.AGENT_LOGIN_DETAILS.column, "imported_at");
});

test("loadSyncStatuses returns the latest timestamp selected for every source", async () => {
  const queried = [];
  const timestamps = Object.fromEntries(
    SYNC_STATUS_SOURCES.map(({ table, column }, index) => [
      `${table}.${column}`,
      `2026-06-24T10:00:0${index}.000Z`
    ])
  );

  const supabase = {
    from(table) {
      const query = {
        select(column) {
          queried.push({ table, column });
          return query;
        },
        not() {
          return query;
        },
        order() {
          return query;
        },
        async limit() {
          const { column } = queried.at(-1);
          return {
            data: [{ [column]: timestamps[`${table}.${column}`] }],
            error: null
          };
        }
      };
      return query;
    }
  };

  const statuses = await loadSyncStatuses(supabase);
  const shopify = statuses.find(status => status.source === "SHOPIFY_SYNC");

  assert.equal(shopify.last_run_at, timestamps["shopify.synced_at"]);
  assert.equal(shopify.status_error, null);
  assert.deepEqual(
    queried.find(query => query.table === "shopify"),
    { table: "shopify", column: "synced_at" }
  );
});

test("loadSyncStatuses isolates a failed table lookup", async () => {
  const errors = [];
  const supabase = {
    from(table) {
      const query = {
        select(column) {
          query.column = column;
          return query;
        },
        not() {
          return query;
        },
        order() {
          return query;
        },
        async limit() {
          if (table === "shopify") {
            return { data: null, error: { message: "column lookup failed" } };
          }
          return {
            data: [{ [query.column]: "2026-06-24T10:00:00.000Z" }],
            error: null
          };
        }
      };
      return query;
    }
  };

  const statuses = await loadSyncStatuses(
    supabase,
    (error, context) => errors.push({ error, context })
  );
  const shopify = statuses.find(status => status.source === "SHOPIFY_SYNC");

  assert.equal(shopify.last_run_at, null);
  assert.equal(shopify.last_status, "ERROR");
  assert.equal(shopify.status_error, "column lookup failed");
  assert.equal(errors[0].context.column, "synced_at");
});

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
    "SYNC_COUNT_JSON:1",
    "updateMasterOrders started",
    "update_master_orders failed. duplicate row"
  ].join("\n"));

  assert.equal(summary.syncCompleted, true);
  assert.equal(summary.syncCount, 1);
  assert.equal(summary.syncFailed, false);
  assert.equal(summary.functionFailed, true);
  assert.equal(summary.processingFailed, true);
  assert.equal(summary.downstreamStatus, "FAILED");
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
  assert.equal(summary.downstreamStatus, "FAILED");
});

test("buildSyncSummary reads Shadowfax daily report row count", () => {
  const summary = buildSyncSummary("SHADOWFAX_SHIPMENT", [
    "Shadowfax shipment synced: 38 rows",
    "SYNC_COUNT_JSON:38",
    "updateMasterOrders completed"
  ].join("\n"));
  assert.equal(summary.syncCompleted, true);
  assert.equal(summary.syncCount, 38);
  assert.equal(summary.functionCompleted, true);
  assert.equal(summary.syncFailed, false);
});

test("buildSyncSummary treats skipped downstream work as completed", () => {
  const summary = buildSyncSummary("SHOPIFY_SYNC", [
    "SYNCED_ORDER_IDS_JSON:[]",
    "SYNC_COUNT_JSON:0",
    "No Shopify orders found in the selected window. Skipping updateMasterOrders."
  ].join("\n"));

  assert.equal(summary.syncCompleted, true);
  assert.equal(summary.syncCount, 0);
  assert.equal(summary.functionCompleted, true);
  assert.equal(summary.functionFailed, false);
  assert.equal(summary.downstreamStatus, "SKIPPED");
});

test("buildSyncSummary treats recovered retry as completed", () => {
  const summary = buildSyncSummary("SHOPIFY_SYNC", [
    "updateMasterOrders started",
    "updateMasterOrders scoped to 872 order(s)",
    "update_master_orders scoped batch 1 failed with a retryable error (57014). Retrying in 2s...",
    "[perf] scope=updateMasterOrders step=update_master_orders_batch duration_ms=12339 success=true batch=1 orders=872",
    "updateMasterOrders batch 1 completed | Orders: 872",
    "updateMasterOrders completed",
    "CHANGED_ORDER_IDS_JSON:[]",
    "updateOrderJourneyLogs skipped (no changed master orders)",
    "SYNCED_ORDER_IDS_JSON:[\"1001\"]",
    "SYNC_COUNT_JSON:872",
    "Done. Shopify last 1 days data synced to Supabase."
  ].join("\n"));

  assert.equal(summary.syncCompleted, true);
  assert.equal(summary.syncCount, 872);
  assert.equal(summary.functionCompleted, true);
  assert.equal(summary.functionFailed, false);
  assert.equal(summary.processingFailed, false);
  assert.equal(summary.downstreamStatus, "COMPLETED");
  assert.equal(summary.retryRecovered, true);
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
