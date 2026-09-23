const tracked = ["display_order_code", "created_at", "uniware_updated_at", "customer_code", "customer_name", "customer_email", "customer_phone", "total_amount", "billing_address", "shipping_address", "facility_code", "item_count", "item_status_summary", "weight", "collectable_amount", "collected_amount", "payment_reconciled"];
const same = (a, b) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);
function diffSaleOrderEvents({ existingRow, normalizedRow, normalizedItems = [], normalizedShipments = [] }) {
  const events = [];
  const add = (event_type, field, old_value, new_value) => events.push({ event_type, field_name: field, old_value, new_value });
  if (!existingRow) return [{ event_type: "ORDER_IMPORTED", field_name: null, old_value: null, new_value: normalizedRow.sale_order_code }];
  if (existingRow.status !== normalizedRow.status) add(normalizedRow.status === "CANCELLED" ? "CANCELLED" : "ORDER_STATUS_CHANGED", "status", existingRow.status, normalizedRow.status);
  if (existingRow.on_hold !== normalizedRow.on_hold) add("ORDER_HOLD_CHANGED", "on_hold", existingRow.on_hold, normalizedRow.on_hold);
  if (["payment_type", "payment_mode", "amount_paid", "transaction_id"].some(k => !same(existingRow[k], normalizedRow[k]))) add("PAYMENT_CHANGED", "payment", null, { payment_type: normalizedRow.payment_type, payment_mode: normalizedRow.payment_mode, amount_paid: normalizedRow.amount_paid, transaction_id: normalizedRow.transaction_id });
  if (!existingRow.awb && normalizedRow.awb) add("AWB_ASSIGNED", "awb", null, normalizedRow.awb);
  if (!same(existingRow.courier, normalizedRow.courier) || !same(existingRow.shipping_provider, normalizedRow.shipping_provider)) add("COURIER_CHANGED", "courier", existingRow.courier, normalizedRow.courier);
  const oldPackages = new Map((existingRow._shipments || []).map(x => [x.shipping_package_code, x]));
  for (const p of normalizedShipments) if (oldPackages.has(p.shipping_package_code) && !same(oldPackages.get(p.shipping_package_code).package_status, p.package_status)) add("PACKAGE_STATUS_CHANGED", p.shipping_package_code, oldPackages.get(p.shipping_package_code).package_status, p.package_status);
  const oldItems = new Map((existingRow._items || []).map(x => [x.sale_order_item_code, x]));
  for (const i of normalizedItems) if (oldItems.has(i.sale_order_item_code) && !same(oldItems.get(i.sale_order_item_code).status_code, i.status_code)) add("ITEM_STATUS_CHANGED", i.sale_order_item_code, oldItems.get(i.sale_order_item_code).status_code, i.status_code);
  for (const [field, event] of [["invoice_code", "INVOICE_CREATED"], ["dispatched_at", "DISPATCHED"], ["delivered_at", "DELIVERED"]]) if (!existingRow[field] && normalizedRow[field]) add(event, field, null, normalizedRow[field]);
  if (!existingRow.is_return && normalizedRow.is_return) add("RETURN_STARTED", "is_return", false, true);
  if (!same(existingRow.return_status, normalizedRow.return_status)) add("RETURN_STATUS_CHANGED", "return_status", existingRow.return_status, normalizedRow.return_status);
  const specialized = new Set(["status", "on_hold", "payment_type", "payment_mode", "amount_paid", "transaction_id", "awb", "courier", "shipping_provider", "invoice_code", "dispatched_at", "delivered_at", "is_return", "return_status"]);
  for (const other of tracked) if (!specialized.has(other) && !same(existingRow[other], normalizedRow[other])) add("OTHER_FIELD_CHANGED", other, existingRow[other], normalizedRow[other]);
  return events;
}
module.exports = { diffSaleOrderEvents };
