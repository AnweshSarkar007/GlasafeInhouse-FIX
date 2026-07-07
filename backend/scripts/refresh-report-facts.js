const path = require("path");
require("dotenv").config({
  path: require("fs").existsSync(path.join(__dirname, "..", ".env"))
    ? path.join(__dirname, "..", ".env")
    : path.join(__dirname, "..", "..", ".env")
});

const { createClient } = require("@supabase/supabase-js");
const {
  refreshReportFactsChunk,
  REPORT_REFRESH_BATCH_SIZE
} = require("../services/updateMasterOrders");

const supabase = createClient(
  process.env.SUPABASE_URL,
  process.env.SUPABASE_SERVICE_ROLE_KEY
);

const MASTER_ORDER_PAGE_SIZE = Number(process.env.REFRESH_REPORT_FACTS_PAGE_SIZE || 1000);
const IST_OFFSET_MS = 5.5 * 60 * 60 * 1000;
const MONTH_KEY_RE = /^\d{4}-\d{2}$/;

function formatIstMonthKey(date = new Date()) {
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Asia/Kolkata",
    year: "numeric",
    month: "2-digit"
  }).formatToParts(date);
  const year = parts.find(part => part.type === "year")?.value;
  const month = parts.find(part => part.type === "month")?.value;
  return `${year}-${month}`;
}

function parseMonthKey(rawValue, fallback = null) {
  const monthKey = String(rawValue || fallback || "").trim();
  if (!MONTH_KEY_RE.test(monthKey)) {
    throw new Error(`Invalid month key "${rawValue}". Expected YYYY-MM.`);
  }
  return monthKey;
}

function monthKeyToUtcBounds(monthKey) {
  const [yearStr, monthStr] = monthKey.split("-");
  const year = Number(yearStr);
  const month = Number(monthStr);
  const startAt = new Date(Date.UTC(year, month - 1, 1) - IST_OFFSET_MS);
  const endAt = new Date(Date.UTC(year, month, 1) - IST_OFFSET_MS);
  return { startAt, endAt };
}

function addMonthKey(monthKey, delta) {
  const [yearStr, monthStr] = monthKey.split("-");
  const date = new Date(Date.UTC(Number(yearStr), Number(monthStr) - 1 + delta, 1));
  return `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, "0")}`;
}

function listMonthKeys(fromMonthKey, toMonthKey) {
  const keys = [];
  for (let cursor = fromMonthKey; cursor <= toMonthKey; cursor = addMonthKey(cursor, 1)) {
    keys.push(cursor);
    if (cursor === toMonthKey) break;
  }
  return keys;
}

function getArgValue(argv, name) {
  const directIndex = argv.indexOf(name);
  if (directIndex >= 0) {
    return argv[directIndex + 1] || "";
  }
  const prefix = `${name}=`;
  const match = argv.find(arg => String(arg).startsWith(prefix));
  return match ? match.slice(prefix.length) : "";
}

function parseCliArgs(argv = process.argv) {
  const fromMonth = parseMonthKey(getArgValue(argv, "--from") || "2024-06");
  const toMonth = parseMonthKey(getArgValue(argv, "--to") || formatIstMonthKey());
  if (fromMonth > toMonth) {
    throw new Error(`--from (${fromMonth}) must be on or before --to (${toMonth})`);
  }
  return { fromMonth, toMonth };
}

async function fetchOrderIdsInWindow({ startAt, endAt, pageSize = MASTER_ORDER_PAGE_SIZE, orderDateNull = false, label }) {
  const orderIds = [];
  let offset = 0;
  let pageNo = 0;

  while (true) {
    let query = supabase
      .from("master_orders")
      .select("order_id_clean")
      .range(offset, offset + pageSize - 1);

    if (orderDateNull) {
      query = query.is("order_date", null);
    } else {
      query = query
        .gte("order_date", startAt.toISOString())
        .lt("order_date", endAt.toISOString())
        .order("order_date", { ascending: true, nullsFirst: false })
        .order("order_id_clean", { ascending: true });
    }

    if (orderDateNull) {
      query = query.order("order_id_clean", { ascending: true });
    }

    const { data, error } = await query;
    if (error) throw error;

    const page = (data || [])
      .map(row => String(row?.order_id_clean || "").trim())
      .filter(Boolean);

    pageNo += 1;
    console.log(`[${label}] page ${pageNo}: fetched ${page.length} order(s)`);
    orderIds.push(...page);

    if (page.length < pageSize) {
      break;
    }

    offset += pageSize;
  }

  return [...new Set(orderIds)];
}

async function refreshIdsInBatches(orderIds, context, failedChunks) {
  if (!orderIds.length) {
    console.log(`[${context.monthKey} ${context.scope}] no matching orders`);
    return;
  }

  console.log(`[${context.monthKey} ${context.scope}] refreshing ${orderIds.length} order(s)`);
  for (let index = 0; index < orderIds.length; index += REPORT_REFRESH_BATCH_SIZE) {
    const batch = orderIds.slice(index, index + REPORT_REFRESH_BATCH_SIZE);
    const chunkNo = Math.floor(index / REPORT_REFRESH_BATCH_SIZE) + 1;
    await refreshReportFactsChunk(batch, { ...context, chunkNo }, failedChunks);
  }
}

async function refreshMonth(monthKey, failedChunks) {
  const { startAt, endAt } = monthKeyToUtcBounds(monthKey);
  console.log(`\n[${monthKey}] window ${startAt.toISOString()} -> ${endAt.toISOString()}`);

  const scopedIds = await fetchOrderIdsInWindow({
    startAt,
    endAt,
    label: `${monthKey} orders`
  });
  await refreshIdsInBatches(scopedIds, { monthKey, scope: "monthly" }, failedChunks);
}

async function refreshNullOrderDates(failedChunks) {
  const ids = await fetchOrderIdsInWindow({
    orderDateNull: true,
    label: "null-order-date"
  });
  await refreshIdsInBatches(ids, { monthKey: "null-order-date", scope: "null-sweep" }, failedChunks);
}

async function runRefreshReportFactsBackfill({ argv = process.argv } = {}) {
  const { fromMonth, toMonth } = parseCliArgs(argv);
  const monthKeys = listMonthKeys(fromMonth, toMonth);
  const failedChunks = [];

  console.log(`Refreshing report_order_facts month by month from ${fromMonth} to ${toMonth}`);
  for (const monthKey of monthKeys) {
    await refreshMonth(monthKey, failedChunks);
  }

  console.log("\nRefreshing rows with NULL order_date");
  await refreshNullOrderDates(failedChunks);

  if (failedChunks.length) {
    console.error("\nFailed chunks:");
    for (const failed of failedChunks) {
      console.error(`- ${failed.month} ${failed.scope} chunk ${failed.chunk} (${failed.size} order(s)): ${failed.message}`);
    }
    const error = new Error(`Backfill finished with ${failedChunks.length} failed chunk(s).`);
    error.failedChunks = failedChunks;
    throw error;
  }

  console.log("\nBackfill completed successfully.");
}

module.exports = {
  addMonthKey,
  fetchOrderIdsInWindow,
  formatIstMonthKey,
  listMonthKeys,
  monthKeyToUtcBounds,
  parseCliArgs,
  refreshIdsInBatches,
  refreshMonth,
  refreshNullOrderDates,
  runRefreshReportFactsBackfill,
  refreshReportFactsChunk,
  __test__: {
    addMonthKey,
    fetchOrderIdsInWindow,
    formatIstMonthKey,
    listMonthKeys,
    monthKeyToUtcBounds,
    parseCliArgs
  }
};

if (require.main === module) {
  runRefreshReportFactsBackfill().catch(error => {
    console.error("refresh-report-facts failed:", error.message || error);
    process.exit(1);
  });
}
