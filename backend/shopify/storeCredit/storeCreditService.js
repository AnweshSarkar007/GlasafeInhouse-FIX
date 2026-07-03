const { shopifyGraphqlRequest } = require("../client/graphqlClient");
const { parseMoneyAmount } = require("../shared/money");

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
};
