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
const MASTER_UPDATE_RPC_RETRY_LIMIT = Number(process.env.MASTER_UPDATE_RPC_RETRY_LIMIT || 3);
// Smaller batches for facts refresh - each order triggers a lateral subquery.
const REPORT_REFRESH_BATCH_SIZE = Number(process.env.REPORT_REFRESH_BATCH_SIZE || 200);

function uniqueOrderIds(orderIds) {
  return [...new Set((orderIds || []).map(value => String(value || "").trim()).filter(Boolean))];
}

function sleep(ms) {
  return new Promise(resolve => setTimeout(resolve, ms));
}

function resolveUpdateScope(argsLength, orderIds) {
  if (argsLength === 0 || orderIds === null) {
    return {
      isFullRefresh: true,
      scopedOrderIds: [],
    };
  }

  if (Array.isArray(orderIds)) {
    return {
      isFullRefresh: false,
      scopedOrderIds: uniqueOrderIds(orderIds),
    };
  }

  return {
    isFullRefresh: false,
    scopedOrderIds: uniqueOrderIds([orderIds]),
  };
}

function isRetryableRpcError(error) {
  const code = String(error?.code || "");
  const message = String(error?.message || "");
  return (
    code === "57014" ||
    /statement timeout|canceling statement due to statement timeout|gateway timeout|timed out|timeout|temporar/i.test(message)
  );
}

function wrapRpcError(rpcName, error, context = "") {
  const details = context ? ` ${context}` : "";
  const wrapped = new Error(`${rpcName} failed.${details} ${error?.message || error}`.trim());
  wrapped.code = error?.code || "";
  wrapped.details = error?.details || "";
  wrapped.hint = error?.hint || "";
  wrapped.rpcName = rpcName;
  wrapped.cause = error;
  return wrapped;
}

async function invokeRpcWithRetry(rpcName, params, { maxAttempts = MASTER_UPDATE_RPC_RETRY_LIMIT, retryLabel = rpcName } = {}) {
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    const { data, error } = await supabase.rpc(rpcName, params);
    if (!error) {
      return { data };
    }

    if (!isRetryableRpcError(error) || attempt === maxAttempts) {
      throw error;
    }

    const waitMs = attempt * 2000;
    console.warn(`${retryLabel} failed with a retryable error (${error.code || error.message}). Retrying in ${waitMs / 1000}s...`);
    await sleep(waitMs);
  }

  return { data: null };
}

async function refreshReportFactsChunk(orderIds, context, failedChunks, { maxAttempts = 2 } = {}) {
  const label = `${context.monthKey} ${context.scope} chunk ${context.chunkNo}`;
  try {
    await invokeRpcWithRetry("refresh_report_order_facts", {
      p_order_ids: orderIds
    }, {
      maxAttempts,
      retryLabel: label
    });
    console.log(`[${label}] refreshed ${orderIds.length} order(s)`);
    return false;
  } catch (error) {
    if (isRetryableRpcError(error) && orderIds.length > 1) {
      const midpoint = Math.ceil(orderIds.length / 2);
      console.warn(`[${label}] timeout after retries for ${orderIds.length} order(s). Splitting into ${midpoint} + ${orderIds.length - midpoint}.`);
      const leftFailed = await refreshReportFactsChunk(orderIds.slice(0, midpoint), { ...context, chunkNo: `${context.chunkNo}.1` }, failedChunks, { maxAttempts });
      const rightFailed = await refreshReportFactsChunk(orderIds.slice(midpoint), { ...context, chunkNo: `${context.chunkNo}.2` }, failedChunks, { maxAttempts });
      return leftFailed || rightFailed;
    }

    const failed = {
      month: context.monthKey,
      scope: context.scope,
      chunk: context.chunkNo,
      size: orderIds.length,
      message: error?.message || String(error)
    };
    if (Array.isArray(failedChunks)) {
      failedChunks.push(failed);
    }
    console.error(`[${label}] failed: ${failed.message}`);
    return true;
  }
}

function perfLog(scope, step, startedAt, extra = {}) {
  const duration_ms = Date.now() - startedAt;
  const parts = [`[perf] scope=${scope}`, `step=${step}`, `duration_ms=${duration_ms}`];
  for (const [k, v] of Object.entries(extra)) {
    parts.push(`${k}=${v}`);
  }
  console.log(parts.join(" "));
}

async function updateMasterOrders(orderIds = null, options = {}) {
  const scopeStart = Date.now();
  console.log("updateMasterOrders started");
  const skipJourneyLogs = options?.skipJourneyLogs === true;

  const { isFullRefresh, scopedOrderIds } = resolveUpdateScope(arguments.length, orderIds);
  const result = {
    mode: isFullRefresh ? "full" : "scoped",
    requestedOrderIds: scopedOrderIds,
    changedOrderIds: [],
    refreshFailed: false,
  };
  let changedOrderIds = [];

  if (!isFullRefresh && !scopedOrderIds.length) {
    console.log("updateMasterOrders skipped (0 scoped order ids)");
    perfLog("updateMasterOrders", "total", scopeStart, { success: true, changedOrderCount: 0, skipped: true });
    return result;
  }

  if (!isFullRefresh) {
    console.log(`updateMasterOrders scoped to ${scopedOrderIds.length} order(s)`);
    for (let i = 0; i < scopedOrderIds.length; i += MASTER_UPDATE_BATCH_SIZE) {
      const batch = scopedOrderIds.slice(i, i + MASTER_UPDATE_BATCH_SIZE);
      const batchStart = Date.now();
      const batchNo = Math.floor(i / MASTER_UPDATE_BATCH_SIZE) + 1;
      try {
        const { data } = await invokeRpcWithRetry("update_master_orders", { p_order_ids: batch }, {
          retryLabel: `update_master_orders scoped batch ${batchNo}`
        });
        if (Array.isArray(data)) {
          changedOrderIds.push(...data.map(value => String(value || "").trim()).filter(Boolean));
        }
      } catch (error) {
        perfLog("updateMasterOrders", "update_master_orders_batch", batchStart, { success: false, code: error.code || "", orders: batch.length });
        throw wrapRpcError("update_master_orders", error, "Run backend/sql/update_master_orders.sql in Supabase.");
      }
      perfLog("updateMasterOrders", "update_master_orders_batch", batchStart, { success: true, batch: batchNo, orders: batch.length });
      console.log(`updateMasterOrders batch ${batchNo} completed | Orders: ${batch.length}`);
    }
  } else {
    const batchStart = Date.now();
    try {
      const { data } = await invokeRpcWithRetry("update_master_orders", { p_order_ids: null }, {
        retryLabel: "update_master_orders full refresh"
      });
      if (Array.isArray(data)) {
        changedOrderIds = data.map(value => String(value || "").trim()).filter(Boolean);
      }
    } catch (error) {
      perfLog("updateMasterOrders", "update_master_orders_full", batchStart, { success: false, code: error.code || "" });
      throw wrapRpcError("update_master_orders", error, "Run backend/sql/update_master_orders.sql in Supabase.");
    }
    perfLog("updateMasterOrders", "update_master_orders_full", batchStart, { success: true, changed: changedOrderIds.length });
  }

  changedOrderIds = uniqueOrderIds(changedOrderIds);
  result.changedOrderIds = changedOrderIds;
  // Report facts also depend on source-only fields such as Shopify tags. A
  // scoped sync can therefore need a facts refresh even when master_orders
  // itself did not change.
  const reportRefreshOrderIds = uniqueOrderIds([
    ...changedOrderIds,
    ...(isFullRefresh ? [] : scopedOrderIds)
  ]);
  console.log("updateMasterOrders completed");
  console.log(`CHANGED_ORDER_IDS_JSON:${JSON.stringify(changedOrderIds)}`);

  if (!changedOrderIds.length) {
    console.log("updateOrderJourneyLogs skipped (no changed master orders)");
  }

  if (changedOrderIds.length && !skipJourneyLogs) {
    console.log(`updateOrderJourneyLogs started for ${changedOrderIds.length} changed order(s)`);

    for (let i = 0; i < changedOrderIds.length; i += MASTER_UPDATE_BATCH_SIZE) {
      const batch = changedOrderIds.slice(i, i + MASTER_UPDATE_BATCH_SIZE);
      const batchStart = Date.now();
      const batchNo = Math.floor(i / MASTER_UPDATE_BATCH_SIZE) + 1;
      try {
        await invokeRpcWithRetry("update_order_journey_logs", { p_order_ids: batch }, {
          retryLabel: `update_order_journey_logs batch ${batchNo}`
        });
      } catch (journeyError) {
        perfLog("updateMasterOrders", "update_order_journey_logs_batch", batchStart, { success: false, code: journeyError.code || "", orders: batch.length });
        const wrappedError = wrapRpcError("update_order_journey_logs", journeyError);
        wrappedError.changedOrderIds = changedOrderIds;
        console.error("updateOrderJourneyLogs failed:", wrappedError);
        throw wrappedError;
      }
      perfLog("updateMasterOrders", "update_order_journey_logs_batch", batchStart, { success: true, batch: batchNo, orders: batch.length });
      console.log(`updateOrderJourneyLogs batch ${batchNo} completed | Orders: ${batch.length}`);
    }

    console.log("updateOrderJourneyLogs completed");
  } else if (changedOrderIds.length) {
    console.log(`updateOrderJourneyLogs skipped for ${changedOrderIds.length} changed order(s) because historical import mode is enabled`);
  }

  // Refresh facts in smaller batches - non-fatal so a timeout here never fails the upload.
  let refreshFailed = false;
  for (let i = 0; i < reportRefreshOrderIds.length; i += REPORT_REFRESH_BATCH_SIZE) {
    const batch = reportRefreshOrderIds.slice(i, i + REPORT_REFRESH_BATCH_SIZE);
    const batchStart = Date.now();
    const batchNo = Math.floor(i / REPORT_REFRESH_BATCH_SIZE) + 1;
    const batchFailed = await refreshReportFactsChunk(batch, {
      monthKey: "sync",
      scope: "refresh",
      chunkNo: batchNo
    }, null, { maxAttempts: 2 });
    refreshFailed = refreshFailed || batchFailed;
    perfLog("updateMasterOrders", "refresh_report_order_facts_batch", batchStart, {
      success: !batchFailed,
      batch: batchNo,
      orders: batch.length
    });
  }

  if (refreshFailed) {
    console.warn(`report_order_facts refresh completed with errors for some batches (${reportRefreshOrderIds.length} total orders). Check [perf] logs above.`);
  } else {
    console.log(`report_order_facts refreshed for ${reportRefreshOrderIds.length} order(s)`);
  }

  result.refreshFailed = refreshFailed;
  perfLog("updateMasterOrders", "total", scopeStart, {
    success: true,
    changedOrderCount: changedOrderIds.length,
    reportRefreshOrderCount: reportRefreshOrderIds.length,
    refreshFailed
  });
  return result;
}

module.exports = {
  updateMasterOrders,
  invokeRpcWithRetry,
  isRetryableRpcError,
  refreshReportFactsChunk,
  REPORT_REFRESH_BATCH_SIZE,
  __test__: {
    isRetryableRpcError,
    resolveUpdateScope,
    uniqueOrderIds,
    refreshReportFactsChunk,
  }
};

if (require.main === module) {
  updateMasterOrders()
    .then(() => process.exit(0))
    .catch((err) => {
      console.error("updateMasterOrders failed:", err);
      process.exit(1);
    });
}
