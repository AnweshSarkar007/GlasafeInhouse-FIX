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

async function updateMasterOrders() {
  console.log("updateMasterOrders started");

  let changedOrderIds = [];
  const { data, error } = await supabase.rpc("update_master_orders_with_changes");

  if (error) {
    console.warn("update_master_orders_with_changes failed, falling back to update_master_orders:", error.message || error);
    const { error: fallbackError } = await supabase.rpc("update_master_orders");
    if (fallbackError) {
      throw fallbackError;
    }
  } else if (Array.isArray(data)) {
    changedOrderIds = data.map(value => String(value || "").trim()).filter(Boolean);
  }

  console.log("updateMasterOrders completed");

  if (!changedOrderIds.length) {
    console.log("updateOrderJourneyLogs skipped (no changed master orders)");
    return;
  }

  console.log(`updateOrderJourneyLogs started for ${changedOrderIds.length} changed order(s)`);

  const { error: journeyError } = await supabase.rpc(
    "update_order_journey_logs",
    { p_order_ids: changedOrderIds }
  );

  if (journeyError) {
    console.error("updateOrderJourneyLogs failed:", journeyError);
    throw journeyError;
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
