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

function buildSyncSummary(type, text) {
  const raw = String(text || "");
  const explicitSyncCount = extractNumericMarker(raw, "SYNC_COUNT_JSON:");
  const syncCount = explicitSyncCount ?? (
    type === "SHOPIFY_SYNC"
      ? parseFirstMatch(raw, /Final total orders:\s*(\d+)/i)
      : type === "DELHIVERY_SHIPMENT"
        ? parseFirstMatch(raw, /Delhivery shipment synced:\s*(\d+)\s+rows/i)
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
  const functionCompleted = /updateOrderJourneyLogs completed|updateOrderJourneyLogs skipped|updateMasterOrders skipped|Skipping updateMasterOrders/i.test(raw);
  const functionFailed = /updateOrderJourneyLogs failed|updateMasterOrders failed|update_master_orders|update_order_journey_logs/i.test(raw)
    && /failed|error/i.test(raw);

  return {
    type,
    syncCompleted,
    syncCount,
    functionStarted: functionStarted || (type === "SHOPIFY_SYNC" && syncCompleted),
    functionCompleted: type === "ABC" ? syncCompleted : functionCompleted,
    functionFailed,
    syncFailed: !syncCompleted,
    processingFailed: syncCompleted && functionFailed,
    raw
  };
}

module.exports = {
  buildSyncSummary,
  extractChangedOrderIds,
  extractJsonMarker,
  extractNumericMarker,
  parseFirstMatch,
};
