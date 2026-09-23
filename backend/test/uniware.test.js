const test = require("node:test");
const assert = require("node:assert/strict");
const { normalizeUniwareTimestamp, derivePaymentType, normalizeSaleOrder } = require("../uniware/shared/normalize");
const { diffSaleOrderEvents } = require("../uniware/shared/eventDiff");

test("Uniware timestamps accept seconds, milliseconds, ISO, and invalid values", () => {
  assert.equal(normalizeUniwareTimestamp(1700000000), "2023-11-14T22:13:20.000Z");
  assert.equal(normalizeUniwareTimestamp(1700000000000), "2023-11-14T22:13:20.000Z");
  assert.equal(normalizeUniwareTimestamp("2024-01-02T03:04:05Z"), "2024-01-02T03:04:05.000Z");
  assert.equal(normalizeUniwareTimestamp("not-a-date"), null);
  assert.equal(normalizeUniwareTimestamp(null), null);
});

test("payment type recognizes COD and paid prepaid orders", () => {
  assert.equal(derivePaymentType({ paymentMode: "COD" }), "COD");
  assert.equal(derivePaymentType({ paymentMode: "UPI" }), "PREPAID");
  assert.equal(derivePaymentType({ amountPaid: 100, totalAmount: 100 }), "PREPAID");
  assert.equal(derivePaymentType({}), "UNKNOWN");
});

test("first-seen orders emit exactly one import event", () => {
  const events = diffSaleOrderEvents({ existingRow: null, normalizedRow: { sale_order_code: "SO-1", status: "CREATED" } });
  assert.deepEqual(events, [{ event_type: "ORDER_IMPORTED", field_name: null, old_value: null, new_value: "SO-1" }]);
});

test("event diff is silent for no-op replays and prioritizes cancellation transition", () => {
  const existingRow = { sale_order_code: "SO-1", status: "CREATED", on_hold: false, payment_type: "COD", payment_mode: "COD", amount_paid: 0, transaction_id: null, awb: null, courier: null, shipping_provider: null, invoice_code: null, dispatched_at: null, delivered_at: null, is_return: false, return_status: null, _items: [], _shipments: [] };
  const noOp = diffSaleOrderEvents({ existingRow, normalizedRow: { ...existingRow }, normalizedItems: [], normalizedShipments: [] });
  assert.deepEqual(noOp, []);
  const changed = diffSaleOrderEvents({ existingRow, normalizedRow: { ...existingRow, status: "CANCELLED", on_hold: true } });
  assert.equal(changed[0].event_type, "CANCELLED");
  assert.equal(changed[1].event_type, "ORDER_HOLD_CHANGED");
});

test("order normalization preserves raw response and item/package payloads", () => {
  const response = { saleOrderDTO: { code: "SO-2", status: "CREATED", cod: true, billingAddress: { id: "BILL" }, addresses: [{ id: "SHIP", type: null }], saleOrderItems: [{ id: "I-1", itemSku: "SKU", statusCode: "FULFILLED", shippingAddressId: "SHIP", totalIntegratedGst: 2 }], shippingPackages: [{ code: "P-1", trackingNumber: "AWB", shippingCourier: "Courier", paymentReconciled: false }] } };
  const mapped = normalizeSaleOrder(response);
  assert.equal(mapped.order.sale_order_code, "SO-2");
  assert.equal(mapped.order.payment_type, "COD");
  assert.equal(mapped.order.awb, "AWB");
  assert.equal(mapped.order.shipping_address.id, "SHIP");
  assert.equal(mapped.order.payment_reconciled, false);
  assert.equal(mapped.order.raw_response, response);
  assert.equal(mapped.items[0].raw_item.id, "I-1");
  assert.equal(mapped.items[0].igst, 2);
  assert.equal(mapped.shipments[0].raw_package.code, "P-1");
});
