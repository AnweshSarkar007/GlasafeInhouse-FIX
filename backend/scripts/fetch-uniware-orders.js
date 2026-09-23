const path = require("path");
require("dotenv").config({ path: require("fs").existsSync(path.join(__dirname, "..", ".env")) ? path.join(__dirname, "..", ".env") : path.join(__dirname, "..", "..", ".env") });
const { runIncrementalSync, runSingleOrderSync } = require("../uniware/orders/orderSync");
const single = process.argv.find(arg => arg.startsWith("--single-order="));
(single ? runSingleOrderSync({ orderCode: single.slice("--single-order=".length) }) : runIncrementalSync())
  .then(result => console.log(`UNIWARE_SYNC_RESULT_JSON:${JSON.stringify(result)}`))
  .catch(error => {
    const status = error.response?.status ? ` (HTTP ${error.response.status})` : "";
    console.error(`Uniware order sync failed during ${error.uniwareStage || "request"}${status}:`, error.response?.data || error.message || error);
    process.exitCode = 1;
  });
