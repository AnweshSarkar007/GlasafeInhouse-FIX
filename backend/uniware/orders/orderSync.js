const { createClient } = require("@supabase/supabase-js");
const { searchSaleOrders, getSaleOrder } = require("../client");
const { normalizeSaleOrder } = require("../shared/normalize");
const { diffSaleOrderEvents } = require("../shared/eventDiff");
const { startSyncRun, finishSyncRun } = require("./syncRunTracking");

const PAGE_SIZE = 100;
const CHUNK_SIZE = 100;
let supabaseClient;
function db() {
  if (!supabaseClient) supabaseClient = createClient(process.env.SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY);
  return supabaseClient;
}
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
function timeout(error) { return String(error?.code || "") === "57014" || /statement timeout|canceling statement due to statement timeout/i.test(String(error?.message || "")); }
async function upsertChunk(table, rows, conflict, attempt = 1) {
  if (!rows.length) return;
  const { error } = await db().from(table).upsert(rows, { onConflict: conflict });
  if (!error) return;
  if (timeout(error) && rows.length > 1) {
    const mid = Math.ceil(rows.length / 2);
    await upsertChunk(table, rows.slice(0, mid), conflict, attempt + 1);
    await upsertChunk(table, rows.slice(mid), conflict, attempt + 1);
    return;
  }
  if (timeout(error) && attempt < 4) { await sleep(attempt * 3000); return upsertChunk(table, rows, conflict, attempt + 1); }
  throw new Error(`${table} upsert failed: ${error.message || error}`);
}
async function upsertSaleOrder(response) {
  const normalized = normalizeSaleOrder(response);
  const row = normalized.order;
  if (!row.sale_order_code) throw new Error("Uniware order response missing sale order code");
  const { data: old, error } = await db().from("uniware_orders").select("*").eq("sale_order_code", row.sale_order_code).maybeSingle();
  if (error) throw new Error(`Could not fetch existing Uniware order: ${error.message}`);
  const [itemsResult, packagesResult] = await Promise.all([
    db().from("uniware_order_items").select("*").eq("sale_order_code", row.sale_order_code),
    db().from("uniware_shipments").select("*").eq("sale_order_code", row.sale_order_code),
  ]);
  if (itemsResult.error || packagesResult.error) throw new Error(`Could not fetch existing Uniware child rows: ${itemsResult.error?.message || packagesResult.error?.message}`);
  const previous = old ? { ...old, _items: itemsResult.data || [], _shipments: packagesResult.data || [] } : null;
  const events = diffSaleOrderEvents({ existingRow: previous, normalizedRow: row, normalizedItems: normalized.items, normalizedShipments: normalized.shipments });
  await upsertChunk("uniware_orders", [row], "sale_order_code");
  for (let i = 0; i < normalized.items.length; i += CHUNK_SIZE) await upsertChunk("uniware_order_items", normalized.items.slice(i, i + CHUNK_SIZE), "sale_order_code,sale_order_item_code");
  for (let i = 0; i < normalized.shipments.length; i += CHUNK_SIZE) await upsertChunk("uniware_shipments", normalized.shipments.slice(i, i + CHUNK_SIZE), "shipping_package_code");
  if (events.length) {
    const eventRows = events.map(event => ({ sale_order_code: row.sale_order_code, event_type: event.event_type, field_name: event.field_name, old_value: event.old_value, new_value: event.new_value, created_at: new Date().toISOString() }));
    const { error: eventError } = await db().from("uniware_order_events").insert(eventRows);
    if (eventError) throw new Error(`Uniware event insert failed: ${eventError.message}`);
  }
  return { code: row.sale_order_code, events: events.length };
}
function extractOrders(page) {
  const body = page?.saleOrders || page?.saleOrderList || page?.orders || page?.elements || page?.data || [];
  return Array.isArray(body) ? body : [];
}
function paginationOf(page, current) {
  const totalPages = Number(page?.totalPages || page?.pageCount || 0);
  const totalRecords = Number(page?.totalRecords || 0);
  const next = page?.nextPage || page?.nextPageNumber;
  const hasNext = page?.hasNext === true || page?.hasNextPage === true || (totalRecords && current + PAGE_SIZE < totalRecords) || (totalPages && current / PAGE_SIZE + 1 < totalPages) || Boolean(next);
  return { hasNext, next: next || current + PAGE_SIZE };
}
async function collectOrderCodes(params) {
  const codes = new Set(); let pageNo = 0; let hasNext = true; let apiCalls = 0;
  while (hasNext) {
    const page = await searchSaleOrders(params, { page: pageNo / PAGE_SIZE, pageSize: PAGE_SIZE }); apiCalls += 1;
    for (const item of extractOrders(page)) {
      const code = item.code || item.saleOrderCode || item.displayOrderCode;
      if (code) codes.add(String(code));
    }
    const pagination = paginationOf(page, pageNo); hasNext = pagination.hasNext; pageNo = Number(pagination.next);
    if (hasNext && (!Number.isFinite(pageNo) || pageNo < 0 || pageNo > 100000)) throw new Error("Uniware returned invalid pagination metadata");
  }
  return { codes: [...codes], apiCalls };
}
async function mapLimit(items, limit, mapper) {
  let cursor = 0;
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (cursor < items.length) { const i = cursor++; await mapper(items[i]); }
  }));
}
function concurrency(env) { const n = Number(env.UNIWARE_FETCH_CONCURRENCY || 4); return Math.max(3, Math.min(5, Number.isFinite(n) ? n : 4)); }
async function runSync({ mode, params }) {
  const runId = await startSyncRun(mode);
  const result = { synced_orders: 0, failed_orders: 0, api_calls: 0, errors: [] };
  try {
    const found = await collectOrderCodes(params); result.api_calls += found.apiCalls;
    await mapLimit(found.codes, concurrency(process.env), async code => {
      try { result.api_calls += 1; const response = await getSaleOrder(code); await upsertSaleOrder(response); result.synced_orders += 1; }
      catch (error) { result.failed_orders += 1; result.errors.push({ order_code: code, message: error.message || String(error) }); }
    });
    result.status = result.failed_orders ? (result.synced_orders ? "PARTIAL_SUCCESS" : "FAILED") : "SUCCESS";
    await finishSyncRun(runId, result);
    return { runId, ...result };
  } catch (error) {
    result.failed_orders += 1; result.errors.push({ message: error.message || String(error) }); result.status = result.synced_orders ? "PARTIAL_SUCCESS" : "FAILED";
    await finishSyncRun(runId, result);
    throw error;
  }
}
async function runIncrementalSync({ env = process.env } = {}) {
  const minutes = Math.max(1, Number(env.UNIWARE_SYNC_LOOKBACK_MINUTES || 15));
  return runSync({ mode: "INCREMENTAL", params: { updatedSinceInMinutes: minutes } });
}
async function runSingleOrderSync({ orderCode }) {
  const code = String(orderCode || "").trim();
  if (!code) throw new Error("orderCode is required");
  const runId = await startSyncRun("SINGLE_ORDER");
  try {
    const response = await getSaleOrder(code);
    await upsertSaleOrder(response);
    const result = { status: "SUCCESS", synced_orders: 1, failed_orders: 0, api_calls: 1, errors: [] };
    await finishSyncRun(runId, result); return { runId, ...result };
  } catch (error) {
    await finishSyncRun(runId, { status: "FAILED", synced_orders: 0, failed_orders: 1, api_calls: 1, errors: [{ order_code: code, message: error.message }] });
    throw error;
  }
}
async function runBackfillSync({ fromDate, toDate = new Date().toISOString().slice(0, 10) }) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(fromDate || "") || !/^\d{4}-\d{2}-\d{2}$/.test(toDate) || fromDate > toDate) throw new Error("Backfill requires valid ordered YYYY-MM-DD fromDate/toDate");
  return runSync({ mode: "BACKFILL", params: { dateType: "CREATED", fromDate: `${fromDate}T00:00:00.000Z`, toDate: `${toDate}T23:59:59.999Z` } });
}
module.exports = { runIncrementalSync, runSingleOrderSync, runBackfillSync, upsertSaleOrder, collectOrderCodes, __test__: { extractOrders, paginationOf, concurrency } };
