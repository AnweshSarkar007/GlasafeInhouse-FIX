const path = require("path");
require("dotenv").config({
  path: require("fs").existsSync(path.join(__dirname, "..", ".env"))
    ? path.join(__dirname, "..", ".env")
    : path.join(__dirname, "..", "..", ".env")
});

const { createClient } = require("@supabase/supabase-js");

const supabase = createClient(
  process.env.SUPABASE_URL,
  process.env.SUPABASE_SERVICE_ROLE_KEY
);

// Larger batches reduce RPC round-trips on large shipment syncs.
const MASTER_UPDATE_BATCH_SIZE = Number(process.env.MASTER_UPDATE_BATCH_SIZE || 2000);
// Smaller batches for facts refresh — each order triggers a lateral subquery.
const REPORT_REFRESH_BATCH_SIZE = Number(process.env.REPORT_REFRESH_BATCH_SIZE || 500);

function uniqueOrderIds(orderIds) {
  return [...new Set((orderIds || []).map(value => String(value || "").trim()).filter(Boolean))];
}

function perfLog(scope, step, startedAt, extra = {}) {
  const duration_ms = Date.now() - startedAt;
  const parts = [`[perf] scope=${scope}`, `step=${step}`, `duration_ms=${duration_ms}`];
  for (const [k, v] of Object.entries(extra)) {
    parts.push(`${k}=${v}`);
  }
  console.log(parts.join(" "));
}

async function updateMasterOrders(orderIds = null) {
  const scopeStart = Date.now();
  console.log("updateMasterOrders started");

  const scopedOrderIds = uniqueOrderIds(orderIds);
  const useScopedUpdate = scopedOrderIds.length > 0;
  let changedOrderIds = [];

  if (useScopedUpdate) {
    console.log(`updateMasterOrders scoped to ${scopedOrderIds.length} order(s)`);
    for (let i = 0; i < scopedOrderIds.length; i += MASTER_UPDATE_BATCH_SIZE) {
      const batch = scopedOrderIds.slice(i, i + MASTER_UPDATE_BATCH_SIZE);
      const batchStart = Date.now();
      const { data, error } = await supabase.rpc("update_master_orders", { p_order_ids: batch });
      if (error) {
        perfLog("updateMasterOrders", "update_master_orders_batch", batchStart, { success: false, code: error.code || "", orders: batch.length });
        throw new Error(`update_master_orders failed for scoped batch. Run backend/sql/update_master_orders.sql in Supabase. ${error.message || error}`);
      }
      if (Array.isArray(data)) {
        changedOrderIds.push(...data.map(value => String(value || "").trim()).filter(Boolean));
      }
      const batchNo = Math.floor(i / MASTER_UPDATE_BATCH_SIZE) + 1;
      perfLog("updateMasterOrders", "update_master_orders_batch", batchStart, { success: true, batch: batchNo, orders: batch.length });
      console.log(`updateMasterOrders batch ${batchNo} completed | Orders: ${batch.length}`);
    }
  } else {
    const batchStart = Date.now();
    const { data, error } = await supabase.rpc("update_master_orders", { p_order_ids: null });
    if (error) {
      perfLog("updateMasterOrders", "update_master_orders_full", batchStart, { success: false, code: error.code || "" });
      throw new Error(`update_master_orders failed. Run backend/sql/update_master_orders.sql in Supabase. ${error.message || error}`);
    } else if (Array.isArray(data)) {
      changedOrderIds = data.map(value => String(value || "").trim()).filter(Boolean);
    }
    perfLog("updateMasterOrders", "update_master_orders_full", batchStart, { success: true, changed: changedOrderIds.length });
  }

  changedOrderIds = uniqueOrderIds(changedOrderIds);
  console.log("updateMasterOrders completed");

  if (!changedOrderIds.length) {
    console.log("updateOrderJourneyLogs skipped (no changed master orders)");
    perfLog("updateMasterOrders", "total", scopeStart, { success: true, changedOrderCount: 0 });
    return;
  }

  console.log(`updateOrderJourneyLogs started for ${changedOrderIds.length} changed order(s)`);

  for (let i = 0; i < changedOrderIds.length; i += MASTER_UPDATE_BATCH_SIZE) {
    const batch = changedOrderIds.slice(i, i + MASTER_UPDATE_BATCH_SIZE);
    const batchStart = Date.now();
    const { error: journeyError } = await supabase.rpc("update_order_journey_logs", { p_order_ids: batch });
    if (journeyError) {
      perfLog("updateMasterOrders", "update_order_journey_logs_batch", batchStart, { success: false, code: journeyError.code || "", orders: batch.length });
      console.error("updateOrderJourneyLogs failed:", journeyError);
      throw journeyError;
    }
    const batchNo = Math.floor(i / MASTER_UPDATE_BATCH_SIZE) + 1;
    perfLog("updateMasterOrders", "update_order_journey_logs_batch", batchStart, { success: true, batch: batchNo, orders: batch.length });
    console.log(`updateOrderJourneyLogs batch ${batchNo} completed | Orders: ${batch.length}`);
  }

  console.log("updateOrderJourneyLogs completed");

  // Refresh facts in smaller batches — non-fatal so a timeout here never fails the upload.
  let refreshFailed = false;
  for (let i = 0; i < changedOrderIds.length; i += REPORT_REFRESH_BATCH_SIZE) {
    const batch = changedOrderIds.slice(i, i + REPORT_REFRESH_BATCH_SIZE);
    const batchStart = Date.now();
    const batchNo = Math.floor(i / REPORT_REFRESH_BATCH_SIZE) + 1;
    const { error: factsError } = await supabase.rpc("refresh_report_order_facts", {
      p_order_ids: batch
    });
    if (factsError) {
      perfLog("updateMasterOrders", "refresh_report_order_facts_batch", batchStart, { success: false, batch: batchNo, orders: batch.length, code: factsError.code || "" });
      console.warn(`refresh_report_order_facts batch ${batchNo} failed (non-fatal): ${factsError.message || factsError}`);
      refreshFailed = true;
      // Continue remaining batches rather than aborting
    } else {
      perfLog("updateMasterOrders", "refresh_report_order_facts_batch", batchStart, { success: true, batch: batchNo, orders: batch.length });
    }
  }

  if (refreshFailed) {
    console.warn(`report_order_facts refresh completed with errors for some batches (${changedOrderIds.length} total orders). Check [perf] logs above.`);
  } else {
    console.log(`report_order_facts refreshed for ${changedOrderIds.length} order(s)`);
  }

  perfLog("updateMasterOrders", "total", scopeStart, { success: true, changedOrderCount: changedOrderIds.length, refreshFailed });
}

module.exports = {
  updateMasterOrders,
};

if (require.main === module) {
  updateMasterOrders()
    .then(() => process.exit(0))
    .catch((err) => {
      console.error("updateMasterOrders failed:", err);
      process.exit(1);
    });
}
