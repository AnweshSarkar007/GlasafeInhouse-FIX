const axios = require("axios");

const SHOPIFY_STORE = String(process.env.SHOPIFY_STORE || "").trim();
const SHOPIFY_API_VERSION = String(process.env.SHOPIFY_API_VERSION || "2026-01").trim();
const SHOPIFY_ACCESS_TOKEN = String(process.env.SHOPIFY_ACCESS_TOKEN || "").trim();
const SHOPIFY_GRAPHQL_URL = `https://${SHOPIFY_STORE}/admin/api/${SHOPIFY_API_VERSION}/graphql.json`;

function sleep(ms) {
  return new Promise(resolve => setTimeout(resolve, ms));
}

function assertShopifyConfig() {
  if (!SHOPIFY_STORE) {
    throw new Error("SHOPIFY_STORE missing");
  }
  if (!SHOPIFY_ACCESS_TOKEN) {
    throw new Error("SHOPIFY_ACCESS_TOKEN missing");
  }
}

function normalizeGraphqlErrors(errors) {
  return (Array.isArray(errors) ? errors : [])
    .map(error => error?.message || JSON.stringify(error))
    .filter(Boolean);
}

async function shopifyGraphqlRequest(query, variables = {}, { maxRetries = 4 } = {}) {
  assertShopifyConfig();

  for (let attempt = 1; attempt <= maxRetries; attempt++) {
    try {
      const res = await axios.post(
        SHOPIFY_GRAPHQL_URL,
        { query, variables },
        {
          headers: {
            "X-Shopify-Access-Token": SHOPIFY_ACCESS_TOKEN,
            "Content-Type": "application/json",
          },
          timeout: 60000,
        }
      );

      const errors = normalizeGraphqlErrors(res.data?.errors);
      if (errors.length) {
        const error = new Error(`Shopify GraphQL error: ${errors.join(" | ")}`);
        error.graphqlErrors = res.data.errors;
        throw error;
      }

      return res.data?.data || {};
    } catch (error) {
      const status = error.response?.status;
      const retryAfterSeconds = Number(error.response?.headers?.["retry-after"] || 2);
      const message = String(error.message || "");
      const retryable =
        [429, 500, 502, 503, 504].includes(status) ||
        /timeout|ECONNRESET|ENOTFOUND|ETIMEDOUT/i.test(message);

      if (retryable && attempt < maxRetries) {
        await sleep(retryAfterSeconds * 1000);
        continue;
      }

      throw error;
    }
  }

  return {};
}

function parseMoneyAmount(value) {
  const raw = value?.amount ?? value?.shopMoney?.amount ?? value;
  if (raw === null || raw === undefined || raw === "") return null;
  const parsed = Number(raw);
  return Number.isFinite(parsed) ? parsed : null;
}

async function getCustomerStoreCredit(customerId) {
  const numericCustomerId = Number(customerId);
  if (!Number.isFinite(numericCustomerId) || numericCustomerId <= 0) {
    throw new Error(`Invalid Shopify customer id: ${customerId}`);
  }

  const query = `
    query getCustomerStoreCredit($id: ID!) {
      customer(id: $id) {
        storeCreditAccounts(first: 10) {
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
  `;

  const gid = `gid://shopify/Customer/${numericCustomerId}`;
  const data = await shopifyGraphqlRequest(query, { id: gid });
  const edges = data?.customer?.storeCreditAccounts?.edges || [];

  return edges.reduce((sum, edge) => {
    const amount = parseMoneyAmount(edge?.node?.balance);
    return sum + (amount || 0);
  }, 0);
}

module.exports = {
  getCustomerStoreCredit,
  parseMoneyAmount,
  shopifyGraphqlRequest,
  __test__: {
    parseMoneyAmount,
  }
};
