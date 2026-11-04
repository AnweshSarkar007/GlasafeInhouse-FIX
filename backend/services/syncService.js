const SYNC_STATUS_SOURCES = Object.freeze([
  { source: "DELHIVERY_SHIPMENT", table: "delhivery", column: "synced_at" },
  { source: "SHADOWFAX_SHIPMENT", table: "shadowfax", column: "synced_at" },
  { source: "SHIPROCKET_SHIPMENT", table: "shiprocket", column: "synced_at" },
  { source: "SHOPIFY_SYNC", table: "shopify", column: "synced_at" },
  { source: "ABC", table: "abc_leads", column: "imported_at" },
  { source: "KWIKENGAGE_AGENT_REPORT", table: "kwikengage_agent_assignments", column: "agent_report_imported_at" },
  { source: "KWIKENGAGE_CSAT_REPORT", table: "kwikengage", column: "csat_report_imported_at" },
  { source: "OZONTEL_AGENT_CALL_SUMMARY", table: "ozontel_agent_call_summary", column: "imported_at" },
  { source: "AGENT_LOGIN_DETAILS", table: "ozontel_agent_login_details", column: "imported_at" }
]);

async function loadSyncStatuses(supabase, onError = () => {}) {
  return Promise.all(
    SYNC_STATUS_SOURCES.map(async ({ source, table, column }) => {
      const { data, error } = await supabase
        .from(table)
        .select(column)
        .not(column, "is", null)
        .order(column, { ascending: false })
        .limit(1);

      if (error) {
        onError(error, { source, table, column });
        return {
          source,
          last_run_at: null,
          last_status: "ERROR",
          last_by: null,
          status_error: error.message || "Status lookup failed"
        };
      }

      return {
        source,
        last_run_at: data?.[0]?.[column] || null,
        last_status: "COMPLETED",
        last_by: null,
        status_error: null
      };
    })
  );
}

function parseFirstMatch(text, regex) {
  const match = String(text || "").match(regex);
  return match ? Number(match[1]) : null;
}

function extractJsonMarker(text, prefix) {
  const lines = String(text || "").split(/\r?\n/);
  const markerLine = [...lines].reverse().find(line => line.startsWith(prefix));
  if (!markerLine) return null;

  const raw = markerLine.slice(prefix.length).trim();
  if (!raw) return null;

  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed)
      ? parsed.map(value => String(value || "").trim()).filter(Boolean)
      : null;
  } catch {
    return null;
  }
}

function extractChangedOrderIds(text) {
  return extractJsonMarker(text, "CHANGED_ORDER_IDS_JSON:");
}

function extractNumericMarker(text, prefix) {
  const lines = String(text || "").split(/\r?\n/);
  const markerLine = [...lines].reverse().find(line => line.startsWith(prefix));
  if (!markerLine) return null;

  const raw = markerLine.slice(prefix.length).trim();
  if (!raw) return null;

  const parsed = Number(raw);
  return Number.isFinite(parsed) ? parsed : null;
}

function detectDownstreamStatus(type, raw) {
  if (type === "ABC") {
    return null;
  }

  if (/updateOrderJourneyLogs completed|updateMasterOrders completed/i.test(raw)) {
    return "COMPLETED";
  }

  if (/updateOrderJourneyLogs skipped|updateMasterOrders skipped|Skipping updateMasterOrders/i.test(raw)) {
    return "SKIPPED";
  }

  if (/updateOrderJourneyLogs failed:|updateMasterOrders failed:|update_master_orders failed[.:]|update_order_journey_logs failed[.:]/i.test(raw)) {
    return "FAILED";
  }

  return null;
}

function buildSyncSummary(type, text) {
  const raw = String(text || "");
  const explicitSyncCount = extractNumericMarker(raw, "SYNC_COUNT_JSON:");
  const syncCount = explicitSyncCount ?? (
    type === "SHOPIFY_SYNC"
      ? parseFirstMatch(raw, /Final total orders:\s*(\d+)/i)
      : type === "DELHIVERY_SHIPMENT"
        ? parseFirstMatch(raw, /Delhivery shipment synced:\s*(\d+)\s+rows/i)
        : type === "SHADOWFAX_SHIPMENT"
          ? parseFirstMatch(raw, /Shadowfax shipment synced:\s*(\d+)\s+rows/i)
          : type === "SHIPROCKET_SHIPMENT"
            ? parseFirstMatch(raw, /Shiprocket shipment synced:\s*(\d+)\s+rows/i)
            : type === "OZONTEL_AGENT_CALL_SUMMARY"
            ? parseFirstMatch(raw, /Ozontel agent call summary synced:\s*(\d+)\s+rows/i)
            : type === "KWIKENGAGE_AGENT_REPORT"
              ? parseFirstMatch(raw, /Kwikengage agent report synced:\s*(\d+)\s+rows/i)
              : type === "KWIKENGAGE_CSAT_REPORT"
                ? parseFirstMatch(raw, /Kwikengage CSAT synced:\s*(\d+)\s+rows/i)
                : type === "AGENT_LOGIN_DETAILS"
                  ? parseFirstMatch(raw, /Ozontel agent login details synced:\s*(\d+)\s+rows/i)
                  : parseFirstMatch(raw, /ABC leads synced:\s*(\d+)\s+rows/i)
  );

  const syncCompleted = type === "SHOPIFY_SYNC"
    ? Boolean(extractJsonMarker(raw, "SYNCED_ORDER_IDS_JSON:")) || /data synced to supabase/i.test(raw)
    : syncCount !== null || /sync completed|data synced to supabase/i.test(raw);

  const functionStarted = /updateMasterOrders started|updateOrderJourneyLogs started/i.test(raw);
  const downstreamStatus = detectDownstreamStatus(type, raw);
  const retryRecovered = /retrying in \d+s/i.test(raw)
    && /updateMasterOrders completed|updateOrderJourneyLogs completed|updateOrderJourneyLogs skipped|updateMasterOrders skipped|Skipping updateMasterOrders/i.test(raw);
  const functionCompleted = type === "ABC"
    ? syncCompleted
    : (downstreamStatus === "COMPLETED" || downstreamStatus === "SKIPPED");
  const functionFailed = downstreamStatus === "FAILED";

  return {
    type,
    syncCompleted,
    syncCount,
    functionStarted: functionStarted || (type === "SHOPIFY_SYNC" && syncCompleted),
    functionCompleted,
    functionFailed,
    syncFailed: !syncCompleted,
    processingFailed: syncCompleted && functionFailed,
    downstreamStatus,
    retryRecovered,
    raw
  };
}

module.exports = {
  SYNC_STATUS_SOURCES,
  buildSyncSummary,
  extractChangedOrderIds,
  extractJsonMarker,
  extractNumericMarker,
  loadSyncStatuses,
  parseFirstMatch,
};
