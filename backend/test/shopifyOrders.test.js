const test = require("node:test");
const assert = require("node:assert/strict");

const { __test__: orderSyncTest } = require("../shopify/orders/orderSync");

test("buildOrderBackfillConfig falls back to 1 day for invalid input", () => {
  const config = orderSyncTest.buildOrderBackfillConfig({
    argv: ["node", "fetch-shopify.js", "--days=99"],
    env: {},
  });

  assert.equal(config.mode, "days");
  assert.equal(config.backfillDays, 1);
  assert.equal(config.queryField, "updated_at");
});

test("buildOrderBackfillConfig builds daily segments for custom ranges", () => {
  const config = orderSyncTest.buildOrderBackfillConfig({
    argv: ["node", "fetch-shopify.js", "--mode=custom", "--start=2026-07-01", "--end=2026-07-03"],
    env: {},
  });

  assert.equal(config.mode, "custom");
  assert.equal(config.startDate, "2026-07-01T00:00:00Z");
  assert.equal(config.endDate, "2026-07-03T00:00:00Z");
  assert.deepEqual(config.segments, [
    { startDate: "2026-07-01T00:00:00Z", endDate: "2026-07-02T00:00:00Z" },
    { startDate: "2026-07-02T00:00:00Z", endDate: "2026-07-03T00:00:00Z" },
    { startDate: "2026-07-03T00:00:00Z", endDate: "2026-07-04T00:00:00Z" },
  ]);
});

test("buildOrderBackfillConfig allows created_at for historical custom backfills", () => {
  const config = orderSyncTest.buildOrderBackfillConfig({
    argv: ["node", "fetch-shopify.js", "--mode=custom", "--start=2024-01-01", "--end=2024-12-31", "--query-field=created_at"],
    env: {},
  });

  assert.equal(config.queryField, "created_at");
});

test("buildShopifyOrderRows maps orders with line items and payment method", () => {
  const rows = orderSyncTest.buildShopifyOrderRows([{
    id: "gid://shopify/Order/1",
    legacyResourceId: "1",
    name: "#1001",
    createdAt: "2026-07-03T10:00:00Z",
    updatedAt: "2026-07-03T10:15:00Z",
    processedAt: "2026-07-03T10:01:00Z",
    cancelledAt: null,
    cancelReason: null,
    tags: ["COD"],
    email: "order@example.com",
    phone: "9999999999",
    displayFinancialStatus: "PAID",
    displayFulfillmentStatus: "FULFILLED",
    paymentGatewayNames: ["Cash on Delivery (COD)"],
    customer: {
      legacyResourceId: "555",
      displayName: "Asha Singh",
      email: "customer@example.com",
      phone: "8888888888",
    },
    billingAddress: {
      name: "Asha Singh",
      phone: "7777777777",
      address1: "MG Road",
      city: "Bengaluru",
      province: "Karnataka",
      zip: "560001",
      country: "India",
    },
    shippingAddress: {
      name: "Asha Singh",
      phone: "6666666666",
      address1: "Church Street",
      city: "Bengaluru",
      province: "Karnataka",
      zip: "560001",
      country: "India",
    },
    totalPriceSet: { shopMoney: { amount: "1200.00", currencyCode: "INR" } },
    subtotalPriceSet: { shopMoney: { amount: "1000.00", currencyCode: "INR" } },
    totalShippingPriceSet: { shopMoney: { amount: "100.00", currencyCode: "INR" } },
    totalTaxSet: { shopMoney: { amount: "50.00", currencyCode: "INR" } },
    totalDiscountsSet: { shopMoney: { amount: "25.00", currencyCode: "INR" } },
    lineItems: {
      edges: [
        { node: { id: "li-1", sku: "SKU-1", quantity: 2 } },
      ]
    },
    fulfillments: [{
      status: "SUCCESS",
      createdAt: "2026-07-03T10:20:00Z",
      updatedAt: "2026-07-03T10:30:00Z",
      deliveredAt: null,
      displayStatus: "IN_TRANSIT",
      trackingInfo: [{ company: "Delhivery", number: "AWB123", url: "https://track.test/AWB123" }],
    }],
    transactions: [{
      kind: "SALE",
      status: "SUCCESS",
      createdAt: "2026-07-03T10:00:30Z",
      processedAt: "2026-07-03T10:01:30Z",
    }],
  }]);

  assert.equal(rows.length, 1);
  assert.equal(rows[0].id, "gid://shopify/Order/1_li-1");
  assert.equal(rows[0].order_id_clean, "1001");
  assert.equal(rows[0].customer_id, 555);
  assert.equal(rows[0].payment_method, "COD");
  assert.equal(rows[0].tracking_number, "AWB123");
  assert.equal(rows[0].lineitem_sku_details, "SKU-1 x 2");
});

test("buildShopifyOrderRows emits placeholder row for orders without line items", () => {
  const rows = orderSyncTest.buildShopifyOrderRows([{
    id: "gid://shopify/Order/2",
    legacyResourceId: "2",
    name: "#1002",
    tags: [],
    paymentGatewayNames: [],
    lineItems: { edges: [] },
    fulfillments: [],
    transactions: [],
  }]);

  assert.equal(rows.length, 1);
  assert.equal(rows[0].id, "gid://shopify/Order/2_noitem");
  assert.equal(rows[0].lineitem_sku_details, null);
});
