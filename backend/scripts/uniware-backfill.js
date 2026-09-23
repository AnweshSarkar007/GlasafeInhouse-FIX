const path = require("path");
require("dotenv").config({ path: require("fs").existsSync(path.join(__dirname, "..", ".env")) ? path.join(__dirname, "..", ".env") : path.join(__dirname, "..", "..", ".env") });
const { runBackfillSync } = require("../uniware/orders/orderSync");
const arg = prefix => process.argv.find(value => value.startsWith(prefix))?.slice(prefix.length);
const fromDate = arg("--from=") || process.env.UNIWARE_BACKFILL_FROM_DATE;
const toDate = arg("--to=") || new Date().toISOString().slice(0, 10);
if (!fromDate) { console.error("Set UNIWARE_BACKFILL_FROM_DATE or pass --from=YYYY-MM-DD; refusing an unbounded backfill."); process.exit(1); }
runBackfillSync({ fromDate, toDate }).then(result => console.log(`UNIWARE_SYNC_RESULT_JSON:${JSON.stringify(result)}`)).catch(error => { console.error("Uniware backfill failed:", error.response?.data || error.message || error); process.exitCode = 1; });
