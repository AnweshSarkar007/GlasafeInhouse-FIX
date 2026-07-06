const test = require("node:test");
const assert = require("node:assert/strict");

const { __test__: moneyTest } = require("../shopify/shared/money");
const { __test__: customerSyncTest } = require("../shopify/customers/customerSync");

test("parseMoneyAmount accepts Shopify money payloads", () => {
  assert.equal(moneyTest.parseMoneyAmount({ amount: "18.50" }), 18.5);
  assert.equal(moneyTest.parseMoneyAmount({ shopMoney: { amount: "22.00" } }), 22);
  assert.equal(moneyTest.parseMoneyAmount(null), null);
});

test("numericCustomerId reads Shopify legacy ids safely", () => {
  assert.equal(customerSyncTest.numericCustomerId({ legacyResourceId: "12345" }), 12345);
  assert.equal(customerSyncTest.numericCustomerId({ legacyResourceId: "" }), null);
  assert.equal(customerSyncTest.numericCustomerId({}), null);
});

test("buildCustomerRow maps customer totals and store credit", () => {
  const row = customerSyncTest.buildCustomerRow({
    legacyResourceId: "98765",
    displayName: "Asha Singh",
    email: "asha@example.com",
    phone: "9999999999",
    numberOfOrders: 4,
    amountSpent: { amount: "1200.00", currencyCode: "INR" }
  }, 150.25);

  assert.equal(row.customer_id, 98765);
  assert.equal(row.customer_name, "Asha Singh");
  assert.equal(row.total_spent, 1200);
  assert.equal(row.orders_count, 4);
  assert.equal(row.average_order_value, 300);
  assert.equal(row.store_credit, 150.25);
});

test("buildCustomerRow handles zero-order customers", () => {
  const row = customerSyncTest.buildCustomerRow({
    legacyResourceId: "321",
    displayName: "Zero Orders",
    numberOfOrders: 0,
    amountSpent: { amount: "0.00", currencyCode: "INR" }
  }, 0);

  assert.equal(row.average_order_value, 0);
  assert.equal(row.orders_count, 0);
  assert.equal(row.total_spent, 0);
});

test("buildCustomerSearch only applies updated_at filters for scoped syncs", () => {
  assert.equal(customerSyncTest.buildCustomerSearch({ mode: "all" }), null);
  assert.equal(
    customerSyncTest.buildCustomerSearch({
      mode: "days",
      startDate: "2026-06-26T00:00:00Z",
      endDate: "2026-06-27T00:00:00Z",
    }),
    "updated_at:>=2026-06-26T00:00:00Z updated_at:<2026-06-27T00:00:00Z"
  );
});
