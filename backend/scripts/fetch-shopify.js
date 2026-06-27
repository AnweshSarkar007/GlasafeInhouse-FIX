const path = require("path");
require("dotenv").config({
  path: require("fs").existsSync(path.join(__dirname, "..", ".env"))
    ? path.join(__dirname, "..", ".env")
    : path.join(__dirname, "..", "..", ".env")
});

const axios = require("axios");
const { createClient } = require("@supabase/supabase-js");

const { updateMasterOrders } = require("../services/updateMasterOrders");
const { getOriginalPaymentMethod } = require("../services/paymentMethod");

const SHOPIFY_URL = `https://${process.env.SHOPIFY_STORE}/admin/api/2026-01/graphql.json`;

const supabase = createClient(
  process.env.SUPABASE_URL,
  process.env.SUPABASE_SERVICE_ROLE_KEY
);

const SHOPIFY_BATCH_SIZE = 75;
const SUPABASE_CHUNK_SIZE = Number(process.env.SHOPIFY_SUPABASE_CHUNK_SIZE || 100);
const MIN_SUPABASE_CHUNK_SIZE = Number(process.env.SHOPIFY_MIN_SUPABASE_CHUNK_SIZE || 25);
const VALID_BACKFILL_DAYS = new Set([1, 2, 5]);

function sleep(ms) {
  return new Promise(resolve => setTimeout(resolve, ms));
}

function money(obj) {
  return obj?.shopMoney?.amount || null;
}

function moneyAmount(obj) {
  const raw = money(obj);
  if (raw === null || raw === undefined || raw === "") return null;

  const amount = Number(raw);
  return Number.isNaN(amount) ? null : amount;
}

function numericCustomerId(customer) {
  const parsed = Number(customer?.legacyResourceId);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : null;
}

function addressText(a) {
  if (!a) return null;
  return [a.address1, a.city, a.province, a.zip, a.country]
    .filter(Boolean)
    .join(", ");
}

function isValidDateOnly(value) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value || "")) return false;

  const parsed = new Date(`${value}T00:00:00.000Z`);
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().startsWith(value);
}

function normalizeBackfillStart(value) {
  if (!value) return null;
  if (!isValidDateOnly(value)) return null;
  return `${value}T00:00:00Z`;
}

function normalizeBackfillEnd(value) {
  if (!value) return null;
  if (!isValidDateOnly(value)) return null;
  return `${value}T00:00:00Z`;
}

function addUtcDays(isoValue, days) {
  const date = new Date(isoValue);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().replace(/\.\d{3}Z$/, "Z");
}

function buildDailySegments(startDate, endDate) {
  const segments = [];
  const overallEndExclusive = addUtcDays(endDate, 1);
  let cursor = startDate;

  while (cursor < overallEndExclusive) {
    const next = addUtcDays(cursor, 1);
    segments.push({
      startDate: cursor,
      endDate: next < overallEndExclusive ? next : overallEndExclusive,
    });
    cursor = next;
  }

  return segments;
}

function getBackfillConfig() {
  const modeArg = process.argv.find(arg => arg.startsWith("--mode="));
  const mode = modeArg ? modeArg.split("=")[1] : process.env.SHOPIFY_BACKFILL_MODE;

  const startArg = process.argv.find(arg => arg.startsWith("--start="));
  const rawStart = startArg ? startArg.split("=")[1] : process.env.SHOPIFY_BACKFILL_START;
  const startDate = normalizeBackfillStart(rawStart);
  const endArg = process.argv.find(arg => arg.startsWith("--end="));
  const rawEnd = endArg ? endArg.split("=")[1] : process.env.SHOPIFY_BACKFILL_END;
  const endDate = normalizeBackfillEnd(rawEnd);

  if (mode === "custom" || (!mode && startDate)) {
    if (!startDate) {
      throw new Error("Custom Shopify backfill requires a valid start date in YYYY-MM-DD format");
    }
    if (!endDate) {
      throw new Error("Custom Shopify backfill requires a valid end date in YYYY-MM-DD format");
    }
    if (endDate < startDate) {
      throw new Error("Custom Shopify backfill end date must be on or after the start date");
    }
    return {
      mode: "custom",
      startDate,
      endDate,
      queryField: "updated_at",
      segments: buildDailySegments(startDate, endDate),
    };
  }

  const daysArg = process.argv.find(arg => arg.startsWith("--days="));
  const rawDays = daysArg ? daysArg.split("=")[1] : process.env.SHOPIFY_BACKFILL_DAYS;
  const days = Number(rawDays || 1);
  const backfillDays = VALID_BACKFILL_DAYS.has(days) ? days : 1;

  return {
    mode: "days",
    backfillDays,
    queryField: "updated_at",
    ...getBackfillRange(backfillDays)
  };
}

function getBackfillRange(days) {
  const start = new Date();
  start.setTime(start.getTime() - (days * 24 * 60 * 60 * 1000));

  const end = new Date();
  end.setTime(end.getTime());

  function formatShopifyTimestamp(value) {
    return value.toISOString().replace(/\.\d{3}Z$/, "Z");
  }

  return {
    startDate: formatShopifyTimestamp(start),
    endDate: formatShopifyTimestamp(end),
  };
}

function cleanOrderId(orderName) {
  if (!orderName) return null;

  return String(orderName)
    .replace("#", "")
    .replace(/\s+/g, "")
    .trim();
}

function getPaidAt(transactions) {
  if (!transactions || transactions.length === 0) return null;

  const paidTxn = transactions.find(t => {
    const kind = String(t.kind || "").toUpperCase();
    const status = String(t.status || "").toUpperCase();
    return ["SALE", "CAPTURE"].includes(kind) && status === "SUCCESS";
  });

  return paidTxn?.processedAt || paidTxn?.createdAt || null;
}

function getFulfilledAt(fulfillments) {
  if (!fulfillments || fulfillments.length === 0) return null;

  const fulfilled = fulfillments.find(f => {
    const status = String(f.status || "").toUpperCase();
    const displayStatus = String(f.displayStatus || "").toUpperCase();

    return (
      ["SUCCESS", "FULFILLED"].includes(status) ||
      ["FULFILLED", "DELIVERED"].includes(displayStatus)
    );
  });

  return (
    fulfilled?.deliveredAt ||
    fulfilled?.updatedAt ||
    fulfilled?.createdAt ||
    fulfillments[0]?.createdAt ||
    null
  );
}

function getTrackingDetails(fulfillments) {
  if (!fulfillments || fulfillments.length === 0) {
    return {
      delivery_partner: null,
      tracking_number: null,
      current_status: null,
      tracking_link: null,
    };
  }

  const fulfillment =
    fulfillments.find(f => f.displayStatus === "DELIVERED") ||
    fulfillments.find(f => f.displayStatus) ||
    fulfillments[0];

  const tracking =
    Array.isArray(fulfillment.trackingInfo) && fulfillment.trackingInfo.length > 0
      ? fulfillment.trackingInfo[0]
      : {};

  return {
    delivery_partner: tracking.company || null,
    tracking_number: tracking.number || null,
    current_status: fulfillment.displayStatus || fulfillment.status || null,
    tracking_link: tracking.url || null,
  };
}

async function shopifyPostWithRetry(payload, maxRetries = 6) {
  for (let attempt = 1; attempt <= maxRetries; attempt++) {
    try {
      const res = await axios.post(SHOPIFY_URL, payload, {
        headers: {
          "X-Shopify-Access-Token": process.env.SHOPIFY_ACCESS_TOKEN,
          "Content-Type": "application/json",
        },
        timeout: 60000,
      });

      if (res.data.errors) {
        console.log("Shopify GraphQL Errors:");
        console.log(JSON.stringify(res.data.errors, null, 2));
        throw new Error("Shopify GraphQL error");
      }

      return res.data.data;

    } catch (err) {
      const status = err.response?.status;
      const retryAfter = err.response?.headers?.["retry-after"] || 60;

      const retryable =
        [429, 500, 502, 503, 504].includes(status) ||
        String(err.message || "").includes("timeout") ||
        String(err.message || "").includes("ECONNRESET");

      if (retryable && attempt < maxRetries) {
        console.log(`Shopify error ${status || err.message}. Waiting ${retryAfter}s before retry ${attempt}/${maxRetries}...`);
        await sleep(Number(retryAfter) * 1000);
        continue;
      }

      throw err;
    }
  }
}

async function fetchOrdersPage(startDate, endDate, afterCursor = null, queryField = "updated_at") {
  const query = `
  query {
    orders(
      first: ${SHOPIFY_BATCH_SIZE},
      after: ${afterCursor ? `"${afterCursor}"` : null},
      query: "${queryField}:>=${startDate} ${queryField}:<${endDate}"
    ) {
      pageInfo {
        hasNextPage
        endCursor
      }
      edges {
        node {
          id
          legacyResourceId
          name

          createdAt
          updatedAt
          processedAt
          cancelledAt
          cancelReason

          tags
          note
          email
          phone

          displayFinancialStatus
          displayFulfillmentStatus
          paymentGatewayNames

          customer {
            id
            legacyResourceId
            displayName
            email
            phone
          }

          billingAddress {
            name
            phone
            address1
            city
            province
            zip
            country
          }

          shippingAddress {
            name
            phone
            address1
            city
            province
            zip
            country
          }

          totalPriceSet {
            shopMoney { amount currencyCode }
          }

          subtotalPriceSet {
            shopMoney { amount currencyCode }
          }

          totalShippingPriceSet {
            shopMoney { amount currencyCode }
          }

          totalTaxSet {
            shopMoney { amount currencyCode }
          }

          totalDiscountsSet {
            shopMoney { amount currencyCode }
          }

          lineItems(first: 100) {
            edges {
              node {
                id
                title
                name
                sku
                vendor
                quantity
                currentQuantity
                refundableQuantity
                fulfillableQuantity
                fulfillmentStatus
              }
            }
          }

          fulfillments(first: 20) {
            id
            status
            createdAt
            updatedAt
            deliveredAt
            displayStatus
            trackingInfo {
              company
              number
              url
            }
          }

          transactions(first: 20) {
            id
            kind
            status
            gateway
            createdAt
            processedAt
            amountSet {
              shopMoney { amount currencyCode }
            }
          }
        }
      }
    }
  }`;

  const data = await shopifyPostWithRetry({ query });

  return {
    orders: data.orders.edges.map(e => e.node),
    hasNextPage: data.orders.pageInfo.hasNextPage,
    endCursor: data.orders.pageInfo.endCursor,
  };
}

function mapRows(orders) {
  const rows = [];

  for (const order of orders) {
    const billing = order.billingAddress || {};
    const shipping = order.shippingAddress || {};
    const customer = order.customer || {};

    const lineItems = order.lineItems?.edges?.map(e => e.node) || [];
    const fulfillments = order.fulfillments || [];
    const transactions = order.transactions || [];
    const trackingDetails = getTrackingDetails(fulfillments);

    const baseRow = {
      name: order.name || null,
      order_id_clean: cleanOrderId(order.name),
      email: order.email || customer.email || null,
      financial_status: order.displayFinancialStatus || null,
      paid_at: getPaidAt(transactions),
      fulfillment_status: order.displayFulfillmentStatus || null,
      fulfilled_at: getFulfilledAt(fulfillments),

      delivery_partner: trackingDetails.delivery_partner,
      tracking_number: trackingDetails.tracking_number,
      current_status: trackingDetails.current_status,
      tracking_link: trackingDetails.tracking_link,

      currency: order.totalPriceSet?.shopMoney?.currencyCode || null,
      subtotal: money(order.subtotalPriceSet),
      shipping: money(order.totalShippingPriceSet),
      taxes: money(order.totalTaxSet),
      total: money(order.totalPriceSet),
      discount_amount: money(order.totalDiscountsSet),
      created_at: order.createdAt || null,

      billing_name: billing.name || customer.displayName || null,
      billing_address1: billing.address1 || null,
      billing_city: billing.city || null,
      billing_zip: billing.zip || null,
      billing_province: billing.province || null,
      billing_country: billing.country || null,
      billing_phone: billing.phone || order.phone || customer.phone || null,

      shipping_name: shipping.name || null,
      shipping_address1: shipping.address1 || null,
      shipping_city: shipping.city || null,
      shipping_zip: shipping.zip || null,
      shipping_province: shipping.province || null,
      shipping_country: shipping.country || null,
      shipping_phone: shipping.phone || null,

      payment_method: getOriginalPaymentMethod(order),
      tags: (order.tags || []).join(", "),
      phone: order.phone || customer.phone || billing.phone || shipping.phone || null,
      customer_name: billing.name || shipping.name || customer.displayName || null,
      customer_id: numericCustomerId(customer),
      customer_address: addressText(billing) || addressText(shipping) || null,

      mrp_total: money(order.subtotalPriceSet),
      payment_tags: (order.paymentGatewayNames || []).join(", "),

      raw_data: order,
      synced_at: new Date().toISOString(),

      line_items: lineItems,
      fulfillments: fulfillments,
      transactions: transactions,

      legacy_order_id: order.legacyResourceId || null,
      updated_at: order.updatedAt || null,
      processed_at: order.processedAt || null,
      cancelled_at: order.cancelledAt || null,
      cancel_reason: order.cancelReason || null,
    };

    if (lineItems.length === 0) {
      rows.push({
        ...baseRow,
        id: `${order.id}_noitem`,
        lineitem_sku_details: null,
      });
    } else {
      for (const item of lineItems) {
        rows.push({
          ...baseRow,
          id: `${order.id}_${item.id}`,
          lineitem_sku_details: `${item.sku || "NO SKU"} x ${item.quantity || 0}`,
        });
      }
    }
  }

  return rows;
}

async function uploadRowsInChunks(rows) {
  if (!rows || rows.length === 0) return;

  for (let i = 0; i < rows.length; i += SUPABASE_CHUNK_SIZE) {
    const chunk = rows.slice(i, i + SUPABASE_CHUNK_SIZE);
    await upsertShopifyChunk(chunk);
  }
}

function isSupabaseTimeout(error) {
  const code = String(error?.code || "");
  const message = String(error?.message || "");
  return code === "57014" || /statement timeout|canceling statement due to statement timeout/i.test(message);
}

async function upsertShopifyChunk(chunk, attempt = 1) {
  const { error } = await supabase
    .from("shopify")
    .upsert(chunk, { onConflict: "id" });

  if (!error) return;

  if (isSupabaseTimeout(error) && chunk.length > MIN_SUPABASE_CHUNK_SIZE) {
    const midpoint = Math.ceil(chunk.length / 2);
    console.warn(`Supabase upsert timed out for ${chunk.length} rows. Retrying as ${midpoint} + ${chunk.length - midpoint} rows...`);
    await upsertShopifyChunk(chunk.slice(0, midpoint), attempt + 1);
    await upsertShopifyChunk(chunk.slice(midpoint), attempt + 1);
    return;
  }

  if (isSupabaseTimeout(error) && attempt < 4) {
    const waitMs = attempt * 3000;
    console.warn(`Supabase upsert timed out for ${chunk.length} rows. Waiting ${waitMs / 1000}s before retry ${attempt}/3...`);
    await sleep(waitMs);
    await upsertShopifyChunk(chunk, attempt + 1);
    return;
  }

  console.error("Supabase error:", error);
  throw new Error("Supabase upsert failed");
}

function perfLog(scope, step, startedAt, extra = {}) {
  const duration_ms = Date.now() - startedAt;
  const parts = [`[perf] scope=${scope}`, `step=${step}`, `duration_ms=${duration_ms}`];
  for (const [k, v] of Object.entries(extra)) parts.push(`${k}=${v}`);
  console.log(parts.join(" "));
}

async function main() {
  const mainStart = Date.now();
  const backfill = getBackfillConfig();
  const { startDate, endDate, queryField } = backfill;

  console.log("Shopify Supabase sync started...");
  console.log(
    backfill.mode === "custom"
      ? `Backfill window: custom ${backfill.startDate.slice(0, 10)} to ${backfill.endDate.slice(0, 10)} via updated_at`
      : `Backfill window: ${backfill.backfillDays} days`
  );
  console.log(`Fetching orders from ${startDate} to ${endDate}`);

  let afterCursor = null;
  let hasNextPage = true;
  let batchNo = 0;
  let totalOrders = 0;
  let totalRows = 0;
  const syncedOrderIds = new Set();
  let totalFetchMs = 0;
  let totalUpsertMs = 0;

  const segments = backfill.mode === "custom"
    ? backfill.segments
    : [{ startDate, endDate }];

  if (backfill.mode === "custom") {
    console.log(`Custom backfill split into ${segments.length} daily chunk(s) to avoid Shopify search limits.`);
  }

  for (const [segmentIndex, segment] of segments.entries()) {
    afterCursor = null;
    hasNextPage = true;

    if (backfill.mode === "custom") {
      console.log(`Processing custom chunk ${segmentIndex + 1}/${segments.length}: ${segment.startDate.slice(0, 10)} to ${segment.endDate.slice(0, 10)}`);
    }

    while (hasNextPage) {
      batchNo++;
      console.log(`Fetching batch ${batchNo}...`);

      const fetchStart = Date.now();
      const result = await fetchOrdersPage(segment.startDate, segment.endDate, afterCursor, queryField);
      totalFetchMs += Date.now() - fetchStart;

      const rows = mapRows(result.orders);
      rows.forEach(row => {
        if (row.order_id_clean) syncedOrderIds.add(row.order_id_clean);
      });

      if (rows.length > 0) {
        const upsertStart = Date.now();
        await uploadRowsInChunks(rows);
        totalUpsertMs += Date.now() - upsertStart;
      }

      totalOrders += result.orders.length;
      totalRows += rows.length;

      console.log(
        `Batch ${batchNo} synced | Orders: ${result.orders.length} | Rows: ${rows.length} | Total orders: ${totalOrders} | Total rows: ${totalRows}`
      );

      hasNextPage = result.hasNextPage;
      afterCursor = result.endCursor;

      if (hasNextPage) {
        await sleep(1500);
      }
    }
  }

  perfLog("SHOPIFY_SYNC", "shopify_fetch_total", mainStart, { batches: batchNo, totalOrders, totalRows, fetch_ms: totalFetchMs, upsert_ms: totalUpsertMs });
  console.log(`SYNCED_ORDER_IDS_JSON:${JSON.stringify([...syncedOrderIds])}`);
  console.log(`SYNC_COUNT_JSON:${totalOrders}`);

  if (syncedOrderIds.size > 0) {
    const masterStart = Date.now();
    const masterResult = await updateMasterOrders([...syncedOrderIds]);
    perfLog("SHOPIFY_SYNC", "updateMasterOrders", masterStart, {
      success: true,
      orderCount: syncedOrderIds.size,
      changedOrderCount: masterResult.changedOrderIds.length,
      refreshFailed: masterResult.refreshFailed
    });
  } else {
    console.log("No Shopify orders found in the selected window. Skipping updateMasterOrders.");
  }

  perfLog("SHOPIFY_SYNC", "total", mainStart, { success: true, totalOrders, totalRows, syncedOrderIds: syncedOrderIds.size });
  console.log(
    backfill.mode === "custom"
      ? `Done. Shopify custom backfill synced to Supabase from ${backfill.startDate.slice(0, 10)} to ${backfill.endDate.slice(0, 10)}.`
      : `Done. Shopify last ${backfill.backfillDays} days data synced to Supabase.`
  );
  console.log(`Final total orders: ${totalOrders}`);
  console.log(`Final total rows: ${totalRows}`);
}

main().catch(err => {
  console.error("Failed:", err.response?.data || err.message || err);
  process.exit(1);
});
