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

  const { error } = await supabase.rpc("update_master_orders");

  if (error) {
    throw error;
  }

  console.log("updateMasterOrders completed");

  console.log("updateOrderJourneyLogs started");

  const { error: journeyError } = await supabase.rpc(
    "update_order_journey_logs"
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
