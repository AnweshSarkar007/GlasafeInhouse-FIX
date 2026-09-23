function normalizeUniwareTimestamp(value) {
  if (value === null || value === undefined || value === "") return null;
  let date;
  if (typeof value === "number" || /^\d+$/.test(String(value).trim())) {
    const raw = Number(value);
    if (!Number.isFinite(raw)) return null;
    const digits = String(Math.trunc(Math.abs(raw))).length;
    date = new Date(digits <= 10 ? raw * 1000 : raw);
  } else date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : date.toISOString();
}
function derivePaymentType(order = {}) {
  if (order.cashOnDelivery === true || order.cod === true) return "COD";
  const mode = String(order.paymentMode || order.payment_mode || order.paymentMethod || "").toUpperCase();
  if (mode.includes("COD") || mode.includes("CASH")) return "COD";
  if (mode) return "PREPAID";
  const paid = Number(order.amountPaid || order.amount_paid || 0);
  const total = Number(order.totalAmount || order.total_amount || 0);
  return paid > 0 && (total <= 0 || paid >= total) ? "PREPAID" : "UNKNOWN";
}
function first(...values) { return values.find(v => v !== undefined && v !== null && v !== "") ?? null; }
function asBoolean(value) {
  if (value === true || value === 1) return true;
  return ["true", "1", "yes", "y"].includes(String(value ?? "").trim().toLowerCase());
}
function normalizeSaleOrder(response = {}) {
  const order = response.saleOrderDTO || response.saleOrder || response.saleorder || response.order || response;
  const items = order.saleOrderItems || order.saleOrderItemList || order.items || [];
  const packages = order.shippingPackages || order.shippingPackageList || order.packages || [];
  const addresses = order.addresses || [];
  const shippingAddressId = items.find(item => item.shippingAddressId)?.shippingAddressId;
  const shipping = order.shippingAddress || addresses.find(a => String(a.id) === String(shippingAddressId)) || addresses.find(a => /SHIP|DELIVERY/i.test(String(a.type || a.addressType || ""))) || {};
  const billing = order.billingAddress || addresses.find(a => /BILL/i.test(String(a.type || a.addressType || ""))) || {};
  const payment = order.paymentDetails || order.paymentDetail || {};
  const statuses = items.map(i => String(i.statusCode || i.status || "").toUpperCase()).filter(Boolean);
  const row = {
    sale_order_code: first(order.code, order.saleOrderCode, order.displayOrderCode),
    display_order_code: first(order.displayOrderCode),
    status: first(order.status, order.statusCode) ? String(first(order.status, order.statusCode)).toUpperCase() : null,
    on_hold: asBoolean(order.onHold ?? order.hold) || items.some(item => asBoolean(item.onHold)),
    created_at: normalizeUniwareTimestamp(first(order.created, order.createdAt, order.creationTime)),
    uniware_updated_at: normalizeUniwareTimestamp(first(order.updated, order.updatedAt, order.lastUpdated, order.updateTime)),
    customer_code: first(order.customerCode, order.customer?.code),
    customer_name: first(order.customerName, order.customer?.name, shipping.name),
    customer_email: first(order.customerEmail, order.notificationEmail, order.customer?.email),
    customer_phone: first(order.customerPhone, order.notificationMobile, order.customer?.phone, shipping.phone),
    payment_type: derivePaymentType({ ...order, ...payment }),
    payment_mode: first(payment.paymentMode, order.paymentMode),
    amount_paid: first(payment.amountPaid, order.amountPaid),
    transaction_id: first(payment.transactionId, order.transactionId),
    total_amount: first(order.totalAmount, order.total),
    billing_address: Object.keys(billing).length ? billing : null,
    shipping_address: Object.keys(shipping).length ? shipping : null,
    facility_code: first(order.facilityCode, order.fulfillmentFacilityCode),
    item_count: items.length,
    item_status_summary: [...new Set(statuses)].join(",") || null,
    awb: first(...packages.map(p => p.awbNumber || p.awb || p.trackingNumber)),
    courier: first(...packages.map(p => p.shippingProvider || p.shippingCourier || p.courierName || p.courier)),
    shipping_provider: first(...packages.map(p => p.shippingProvider)),
    invoice_code: first(order.invoiceCode, ...packages.map(p => p.invoiceCode)),
    dispatched_at: normalizeUniwareTimestamp(first(order.dispatchedAt, ...packages.map(p => p.dispatchedAt || p.dispatched))),
    delivered_at: normalizeUniwareTimestamp(first(order.deliveredAt, ...packages.map(p => p.deliveredAt || p.delivered))),
    weight: first(order.weight, ...packages.map(p => p.weight || p.actualWeight || p.estimatedWeight)),
    collectable_amount: first(order.collectableAmount, ...packages.map(p => p.collectableAmount)),
    collected_amount: first(order.collectedAmount, ...packages.map(p => p.collectedAmount)),
    payment_reconciled: order.paymentReconciled ?? packages.find(p => p.paymentReconciled !== undefined)?.paymentReconciled ?? null,
    is_return: asBoolean(order.isReturn) || Boolean(order.returnStatus),
    return_status: first(order.returnStatus),
    raw_response: response,
    synced_at: new Date().toISOString(),
  };
  return { order: row, items: normalizeSaleOrderItems(items, row.sale_order_code), shipments: normalizeShippingPackages(packages, row.sale_order_code) };
}
function normalizeSaleOrderItems(items = [], code) {
  return items.map(item => ({
    sale_order_code: code,
    sale_order_item_code: first(item.code, item.saleOrderItemCode, item.orderItemCode, item.id),
    item_sku: first(item.itemSku, item.skuCode, item.sku),
    item_name: first(item.itemName, item.name),
    quantity: first(item.quantity, item.totalQuantity),
    status_code: first(item.statusCode, item.status) ? String(first(item.statusCode, item.status)).toUpperCase() : null,
    selling_price: first(item.sellingPrice, item.price),
    igst: item.igst ?? item.igstAmount ?? item.totalIntegratedGst ?? 0,
    cgst: item.cgst ?? item.cgstAmount ?? item.totalCentralGst ?? 0,
    sgst: item.sgst ?? item.sgstAmount ?? item.totalStateGst ?? 0,
    utgst: item.utgst ?? item.utgstAmount ?? item.totalUnionTerritoryGst ?? 0,
    raw_item: item,
  })).filter(row => row.sale_order_item_code);
}
function normalizeShippingPackages(packages = [], code) {
  return packages.map(p => ({
    sale_order_code: code,
    shipping_package_code: first(p.code, p.shippingPackageCode, p.packageCode),
    package_status: first(p.status, p.statusCode) ? String(first(p.status, p.statusCode)).toUpperCase() : null,
    awb: first(p.awbNumber, p.awb, p.trackingNumber),
    courier: first(p.shippingProvider, p.shippingCourier, p.courierName, p.courier),
    invoice_code: first(p.invoiceCode),
    dispatched_at: normalizeUniwareTimestamp(first(p.dispatchedAt, p.dispatchDate, p.dispatched)),
    delivered_at: normalizeUniwareTimestamp(first(p.deliveredAt, p.deliveryDate, p.delivered)),
    weight: first(p.weight, p.actualWeight, p.estimatedWeight),
    collectable_amount: first(p.collectableAmount),
    collected_amount: first(p.collectedAmount),
    raw_package: p,
  })).filter(row => row.shipping_package_code);
}
module.exports = { normalizeUniwareTimestamp, derivePaymentType, normalizeSaleOrder, normalizeSaleOrderItems, normalizeShippingPackages };
