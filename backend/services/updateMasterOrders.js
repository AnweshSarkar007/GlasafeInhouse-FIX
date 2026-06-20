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

function uniqueOrderIds(orderIds) {
  return [...new Set((orderIds || []).map(value => String(value || "").trim()).filter(Boolean))];
}

async function updateMasterOrders(orderIds = null) {
  console.log("updateMasterOrders started");

  const scopedOrderIds = uniqueOrderIds(orderIds);
  const useScopedUpdate = scopedOrderIds.length > 0;
  let changedOrderIds = [];

  if (useScopedUpdate) {
    console.log(`updateMasterOrders scoped to ${scopedOrderIds.length} order(s)`);
    for (let i = 0; i < scopedOrderIds.length; i += MASTER_UPDATE_BATCH_SIZE) {
      const batch = scopedOrderIds.slice(i, i + MASTER_UPDATE_BATCH_SIZE);
      const { data, error } = await supabase.rpc("update_master_orders", { p_order_ids: batch });
      if (error) {
        throw new Error(`update_master_orders failed for scoped batch. Run backend/sql/update_master_orders.sql in Supabase. ${error.message || error}`);
      }
      if (Array.isArray(data)) {
        changedOrderIds.push(...data.map(value => String(value || "").trim()).filter(Boolean));
      }
      console.log(`updateMasterOrders batch ${Math.floor(i / MASTER_UPDATE_BATCH_SIZE) + 1} completed | Orders: ${batch.length}`);
    }
  } else {
    const { data, error } = await supabase.rpc("update_master_orders", { p_order_ids: null });

    if (error) {
      throw new Error(`update_master_orders failed. Run backend/sql/update_master_orders.sql in Supabase. ${error.message || error}`);
    } else if (Array.isArray(data)) {
      changedOrderIds = data.map(value => String(value || "").trim()).filter(Boolean);
    }
  }

  changedOrderIds = uniqueOrderIds(changedOrderIds);

  console.log("updateMasterOrders completed");

  if (!changedOrderIds.length) {
    console.log("updateOrderJourneyLogs skipped (no changed master orders)");
    return;
  }

  console.log(`updateOrderJourneyLogs started for ${changedOrderIds.length} changed order(s)`);

  for (let i = 0; i < changedOrderIds.length; i += MASTER_UPDATE_BATCH_SIZE) {
    const batch = changedOrderIds.slice(i, i + MASTER_UPDATE_BATCH_SIZE);
    const { error: journeyError } = await supabase.rpc("update_order_journey_logs", { p_order_ids: batch });
    if (journeyError) {
      console.error("updateOrderJourneyLogs failed:", journeyError);
      throw journeyError;
    }
    console.log(`updateOrderJourneyLogs batch ${Math.floor(i / MASTER_UPDATE_BATCH_SIZE) + 1} completed | Orders: ${batch.length}`);
  }

  console.log("updateOrderJourneyLogs completed");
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
