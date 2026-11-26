const fs = require("fs");
const path = require("path");
require("dotenv").config({
  path: fs.existsSync(path.join(__dirname, "..", ".env"))
    ? path.join(__dirname, "..", ".env")
    : path.join(__dirname, "..", "..", ".env")
});

const { createClient } = require("@supabase/supabase-js");
const {
  getShadowfaxFinalStatus,
  getUnmappedShadowfaxStatus
} = require("../services/courierStatus");
const { updateMasterOrders } = require("../services/updateMasterOrders");

const PAGE_SIZE = 1000;
const WRITE_CONCURRENCY = 10;
const APPLY_CHANGES = process.argv.includes("--apply");
const REFRESH_ALL_MASTER_ORDERS = process.argv.includes("--refresh-master");

let supabase;

function createSupabaseClient() {
  for (const name of ["SUPABASE_URL", "SUPABASE_SERVICE_ROLE_KEY"]) {
    if (!process.env[name]) throw new Error(`${name} is required to inspect Shadowfax rows.`);
  }
  return createClient(process.env.SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY);
}

function toStatusContext(row) {
  return {
    status: row.status,
    orderStatus: row.order_status,
    subcategory: row.subcategory,
    category: row.category,
    deliveryDate: row.delivery_date,
    rtoDate: row.rto_date,
    cancelledDate: row.cancelled_date,
    noOfAttempts: row.no_of_attempts
  };
}

async function fetchAllShadowfaxRows() {
  const rows = [];
  for (let offset = 0; ; offset += PAGE_SIZE) {
    const { data, error } = await supabase
      .from("shadowfax")
      .select("awb, client_order_id, status, order_status, subcategory, category, delivery_date, rto_date, cancelled_date, no_of_attempts, final_status, status_is_mapped")
      .order("awb", { ascending: true })
      .range(offset, offset + PAGE_SIZE - 1);
    if (error) throw error;
    rows.push(...(data || []));
    if (!data || data.length < PAGE_SIZE) return rows;
  }
}

function makeRemap(row) {
  const context = toStatusContext(row);
  return {
    ...row,
    next_final_status: getShadowfaxFinalStatus(context),
    next_status_is_mapped: !getUnmappedShadowfaxStatus(context)
  };
}

function isChanged(row) {
  return row.final_status !== row.next_final_status || row.status_is_mapped !== row.next_status_is_mapped;
}

function printSummary(rows, changedRows) {
  const totals = new Map();
  for (const row of changedRows) {
    const key = `${row.final_status || "(null)"} -> ${row.next_final_status}`;
    totals.set(key, (totals.get(key) || 0) + 1);
  }
  console.log(`Shadowfax rows inspected: ${rows.length}`);
  console.log(`Rows requiring remap: ${changedRows.length}`);
  for (const [mapping, count] of [...totals.entries()].sort(([a], [b]) => a.localeCompare(b))) {
    console.log(`  ${mapping}: ${count}`);
  }
  if (!APPLY_CHANGES) {
    console.log("Dry run only. Re-run with --apply to update Shadowfax and refresh matching master orders.");
  }
}

async function updateShadowfaxRows(changedRows) {
  const failures = [];
  for (let offset = 0; offset < changedRows.length; offset += WRITE_CONCURRENCY) {
    const batch = changedRows.slice(offset, offset + WRITE_CONCURRENCY);
    const results = await Promise.all(batch.map(async row => {
      const { data, error } = await supabase
        .from("shadowfax")
        .update({
          final_status: row.next_final_status,
          status_is_mapped: row.next_status_is_mapped
        })
        .eq("awb", row.awb)
        .select("awb");
      if (error) return { awb: row.awb, error };
      if (!data?.length) return { awb: row.awb, error: new Error("row was not found during update") };
      return null;
    }));
    failures.push(...results.filter(Boolean));
    console.log(`Updated Shadowfax mapping rows: ${Math.min(offset + batch.length, changedRows.length)}/${changedRows.length}`);
  }
  return failures;
}

async function refreshMasterOrders(orderIds) {
  const result = await updateMasterOrders(orderIds);
  console.log(`Processed ${orderIds.length} master order IDs; ${result.changedOrderIds.length} master rows changed; report-fact refresh failures: ${result.refreshFailed ? "yes" : "no"}.`);
}

async function main() {
  if (process.argv.includes("--help")) {
    console.log("Usage: node scripts/remap-shadowfax-statuses.js [--apply] [--refresh-master]");
    console.log("Default is read-only. --apply updates changed Shadowfax mappings and refreshes affected master orders.");
    console.log("Use --refresh-master with --apply to retry a master refresh after a prior partial run.");
    return;
  }

  supabase = createSupabaseClient();
  const rows = await fetchAllShadowfaxRows();
  const changedRows = rows.map(makeRemap).filter(isChanged);
  printSummary(rows, changedRows);
  if (!APPLY_CHANGES) return;

  console.log("--apply selected: writing remapped Shadowfax statuses and refreshing master orders.");
  const failures = await updateShadowfaxRows(changedRows);
  const refreshRows = REFRESH_ALL_MASTER_ORDERS ? rows : changedRows;
  const orderIds = [...new Set(refreshRows.map(row => String(row.client_order_id || "").trim()).filter(Boolean))];
  if (orderIds.length) await refreshMasterOrders(orderIds);
  if (failures.length) {
    console.error(`Shadowfax row updates failed: ${failures.length}. Master orders were refreshed for all listed order IDs; run again after resolving errors.`);
    for (const failure of failures.slice(0, 20)) {
      console.error(`  AWB ${failure.awb}: ${failure.error.message || failure.error}`);
    }
    process.exitCode = 1;
  }
}

main().catch(error => {
  console.error(`Shadowfax status remap failed: ${error.message || error}`);
  process.exitCode = 1;
});
