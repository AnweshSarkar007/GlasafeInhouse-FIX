const { createClient } = require("@supabase/supabase-js");

const { shopifyGraphqlRequest } = require("../client/graphqlClient");
const { buildCustomerSyncConfig } = require("../shared/syncConfig");
const { parseMoneyAmount } = require("../shared/money");
const { getCustomerStoreCredit } = require("../storeCredit/storeCreditService");

const SHOPIFY_CUSTOMER_BATCH_SIZE = Number(process.env.SHOPIFY_CUSTOMER_BATCH_SIZE || 100);
const SHOPIFY_CUSTOMER_UPSERT_CHUNK_SIZE = Number(process.env.SHOPIFY_CUSTOMER_UPSERT_CHUNK_SIZE || 200);
const STORE_CREDIT_CONCURRENCY = Math.max(1, Number(process.env.SHOPIFY_STORE_CREDIT_CONCURRENCY || 5));

let supabaseClient = null;

function sleep(ms) {
  return new Promise(resolve => setTimeout(resolve, ms));
}

function moneyToNumeric(value) {
  const parsed = parseMoneyAmount(value);
  return parsed === null ? 0 : Number(parsed.toFixed(2));
}

function numericCustomerId(customer) {
  const raw = customer?.legacyResourceId;
  const parsed = Number(raw);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : null;
}

function getSupabase() {
  if (!supabaseClient) {
    supabaseClient = createClient(
      process.env.SUPABASE_URL,
      process.env.SUPABASE_SERVICE_ROLE_KEY
    );
  }
  return supabaseClient;
}

function bestCustomerName(customer) {
  const name = String(customer?.displayName || "").trim();
  return name || null;
}

function normalizeText(value) {
  const text = String(value || "").trim();
  return text || null;
}

function buildCustomerSearch(config) {
  if (config.mode === "days" || config.mode === "custom") {
    return `updated_at:>=${config.startDate} updated_at:<${config.endDate}`;
  }
  return null;
}

async function verifyStoreCreditAccess() {
  const query = `
    query verifyStoreCreditAccess {
      customers(first: 1) {
        edges {
          node {
            legacyResourceId
            storeCreditAccounts(first: 1) {
              edges {
                node {
                  balance {
                    amount
                    currencyCode
                  }
                }
              }
            }
          }
        }
      }
    }
  `;

  await shopifyGraphqlRequest(query, {});
}

async function fetchGrantedAccessScopes() {
  const query = `
    query fetchGrantedAccessScopes {
      appInstallation {
        accessScopes {
          handle
        }
      }
    }
  `;

  const data = await shopifyGraphqlRequest(query, {});
  return (data?.appInstallation?.accessScopes || [])
    .map(scope => String(scope?.handle || "").trim())
    .filter(Boolean)
    .sort();
}

async function fetchCustomersPage(config, afterCursor = null) {
  const search = buildCustomerSearch(config);
  const queryArg = search ? `, query: ${JSON.stringify(search)}` : "";
  const afterArg = afterCursor ? `, after: ${JSON.stringify(afterCursor)}` : "";

  const query = `
    query fetchCustomersPage {
      customers(first: ${SHOPIFY_CUSTOMER_BATCH_SIZE}${afterArg}${queryArg}) {
        pageInfo {
          hasNextPage
          endCursor
        }
        edges {
          node {
            id
            legacyResourceId
            displayName
            email
            phone
            numberOfOrders
            amountSpent {
              amount
              currencyCode
            }
          }
        }
      }
    }
  `;

  const data = await shopifyGraphqlRequest(query, {});
  const edges = data?.customers?.edges || [];

  return {
    customers: edges.map(edge => edge.node).filter(Boolean),
    hasNextPage: data?.customers?.pageInfo?.hasNextPage === true,
    endCursor: data?.customers?.pageInfo?.endCursor || null,
  };
}

async function mapWithConcurrency(items, limit, mapper) {
  const results = new Array(items.length);
  let cursor = 0;

  async function worker() {
    while (cursor < items.length) {
      const index = cursor;
      cursor += 1;
      results[index] = await mapper(items[index], index);
    }
  }

  await Promise.all(
    Array.from({ length: Math.min(limit, items.length) }, () => worker())
  );

  return results;
}

function buildCustomerRow(customer, storeCredit) {
  const customerId = numericCustomerId(customer);
  if (!customerId) return null;

  const totalSpent = moneyToNumeric(customer?.amountSpent);
  const rawOrderCount = Number(customer?.numberOfOrders || 0);
  const orderCount = Number.isFinite(rawOrderCount) && rawOrderCount > 0 ? rawOrderCount : 0;
  const averageOrderValue = orderCount > 0 ? Number((totalSpent / orderCount).toFixed(2)) : 0;

  return {
    customer_id: customerId,
    customer_name: bestCustomerName(customer),
    email: normalizeText(customer?.email),
    phone: normalizeText(customer?.phone),
    total_spent: totalSpent,
    orders_count: orderCount,
    average_order_value: averageOrderValue,
    store_credit: Number(Number(storeCredit || 0).toFixed(2)),
    updated_at: new Date().toISOString(),
  };
}

async function upsertCustomerChunk(chunk) {
  const { error } = await getSupabase()
    .from("shopify_customers")
    .upsert(chunk, { onConflict: "customer_id" });

  if (error) {
    throw new Error(`shopify_customers upsert failed: ${error.message || error}`);
  }
}

async function uploadCustomers(rows) {
  for (let index = 0; index < rows.length; index += SHOPIFY_CUSTOMER_UPSERT_CHUNK_SIZE) {
    const chunk = rows.slice(index, index + SHOPIFY_CUSTOMER_UPSERT_CHUNK_SIZE);
    await upsertCustomerChunk(chunk);
  }
}

async function runCustomerSync({ argv = process.argv, logger = console, env = process.env } = {}) {
  const config = buildCustomerSyncConfig({ argv, env });
  logger.log("Shopify customer sync started...");
  logger.log(`Mode: ${config.mode}`);
  if (config.startDate && config.endDate) {
    logger.log(`Customer sync window: ${config.startDate} to ${config.endDate}`);
  }

  const grantedScopes = await fetchGrantedAccessScopes();
  logger.log(`Granted access scopes: ${grantedScopes.join(", ") || "(none)"}`);
  logger.log(
    `Store credit scope present: ${grantedScopes.includes("read_store_credit_accounts") ? "YES" : "NO"}`
  );

  await verifyStoreCreditAccess();
  logger.log("Store credit access verified.");

  let afterCursor = null;
  let hasNextPage = true;
  let totalFetchedCustomers = 0;
  let totalSyncedCustomers = 0;
  let batchNo = 0;

  while (hasNextPage) {
    batchNo += 1;
    const page = await fetchCustomersPage(config, afterCursor);
    totalFetchedCustomers += page.customers.length;
    logger.log(`Customer batch ${batchNo} fetched | Rows: ${page.customers.length} | Total customers: ${totalFetchedCustomers}`);

    logger.log(`Customer batch ${batchNo} store credit phase started | Customers: ${page.customers.length}`);
    const rows = (await mapWithConcurrency(page.customers, STORE_CREDIT_CONCURRENCY, async customer => {
      const customerId = numericCustomerId(customer);
      if (!customerId) return null;

      const storeCredit = await getCustomerStoreCredit(customerId);
      return buildCustomerRow(customer, storeCredit);
    })).filter(Boolean);

    logger.log(`Customer batch ${batchNo} upsert phase started | Rows: ${rows.length}`);
    await uploadCustomers(rows);
    totalSyncedCustomers += rows.length;
    logger.log(`Customer batch ${batchNo} completed | Synced rows: ${rows.length} | Total synced: ${totalSyncedCustomers}`);

    hasNextPage = page.hasNextPage;
    afterCursor = page.endCursor;

    if (hasNextPage) {
      await sleep(1000);
    }
  }

  try {
    const { data, error } = await getSupabase().rpc(
      "update_shopify_customers_last_order_date",
      { p_customer_ids: null }
    );
    if (error) {
      throw error;
    }
    logger.log(`shopify_customers last_order_date refreshed | Rows changed: ${data ?? 0}`);
  } catch (error) {
    logger.log(
      `shopify_customers last_order_date refresh failed (non-fatal): ${error?.message || error}`
    );
  }

  logger.log(`SYNC_COUNT_JSON:${totalSyncedCustomers}`);
  logger.log(`Done. Shopify customers synced: ${totalSyncedCustomers}`);
}

module.exports = {
  buildCustomerRow,
  buildCustomerSearch,
  buildCustomerSyncConfig,
  numericCustomerId,
  runCustomerSync,
  __test__: {
    buildCustomerRow,
    buildCustomerSearch,
    buildCustomerSyncConfig,
    numericCustomerId,
  }
};
