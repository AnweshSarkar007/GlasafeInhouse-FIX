const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const ordersSql = fs.readFileSync(path.join(__dirname, "../sql/founder_dashboard_orders.sql"), "utf8");
const factsSql = fs.readFileSync(path.join(__dirname, "../sql/report/report_order_facts.sql"), "utf8");
const tagUtilsSql = fs.readFileSync(path.join(__dirname, "../sql/report/agent_tag_utils.sql"), "utf8");

function cancellationBucket({ cancelled, rto, tag, pincode, offer, customer }) {
  if (!cancelled || rto) return null;
  if (tag) return tag;
  if (pincode) return "Pincode_Nonfunctional";
  if (offer) return "Offer_Not_Applied";
  if (customer) return "Customer_Cancelled";
  return "Customer_Cancelled";
}

function hasExactShopifyToken(tags, candidate) {
  return String(tags || "").split(",").some(tag => tag.trim().toLowerCase() === candidate.toLowerCase());
}

function normalizeCancellationTag(tag) {
  const normalized = String(tag || "").trim().toLowerCase();
  if (["c2p_cancelled", "c2p-order-cancelled"].includes(normalized)) return "C2P_Cancelled";
  if (normalized === "cod_cancelled") return "COD_CANCELLED";
  if (["cx_nc", "cx_asked_to_cancel"].includes(normalized)) return "CX_NC";
  if (normalized === "prod/color_changeby_cx") return "Prod/color_changeby_cx";
  if (normalized === "offer_not_applied") return "Offer_Not_Applied";
  if (normalized === "customer_cancelled") return "Customer_Cancelled";
  if (normalized === "pincode_nonfunctional") return "Pincode_Nonfunctional";
  return normalized.includes("cancel") ? "Customer_Cancelled" : null;
}

test("cancellation tags use exact, case-insensitive Shopify tokens", () => {
  assert.equal(hasExactShopifyToken("customer_cancelled, Pincode_Nonfunctional", "CUSTOMER_CANCELLED"), true);
  assert.equal(hasExactShopifyToken("Customer_Cancelled_Old", "Customer_Cancelled"), false);
  assert.equal(hasExactShopifyToken("offer_not_applied_old", "offer_not_applied"), false);
  assert.match(factsSql, /shopify_tags_contains_any\(coalesce\(sl\.tags, ''\), array\['Customer_Cancelled'\]\)/);
  assert.match(factsSql, /shopify_tags_contains_any\(coalesce\(sl\.tags, ''\), array\['Pincode_Nonfunctional'\]\)/);
  assert.match(factsSql, /shopify_tags_contains_any\(coalesce\(sl\.tags, ''\), array\['offer_not_applied'\]\)/);
  assert.match(ordersSql, /when c\.raw_is_cancelled and not c\.is_rto and c\.cancel_pincode_nonfunctional then 'Pincode_Nonfunctional'[\s\S]*when c\.raw_is_cancelled and not c\.is_rto and c\.cancel_offer_not_applied then 'Offer_Not_Applied'[\s\S]*when c\.raw_is_cancelled and not c\.is_rto and c\.cancel_customer_cancelled then 'Customer_Cancelled'/);
  assert.match(tagUtilsSql, /create or replace function public\.shopify_tags_contains_any/);
  assert.match(tagUtilsSql, /where t\.tag = any \(nc\.candidates\)/);
  assert.doesNotMatch(factsSql, /shopify_tags_contains_any\([^\n]+Customer_Cancelled_Old/);
  assert.equal(normalizeCancellationTag("C2P_Cancelled"), "C2P_Cancelled");
  assert.equal(normalizeCancellationTag("C2P-ORDER-CANCELLED"), "C2P_Cancelled");
  assert.equal(normalizeCancellationTag("new_unknown_cancel_reason"), "Customer_Cancelled");
  assert.equal(normalizeCancellationTag("campaign_tag"), null);
});

test("cancellation bucket priority is mutually exclusive and excludes RTO overlap", () => {
  assert.equal(cancellationBucket({ cancelled: true, rto: false, tag: "C2P_Cancelled" }), "C2P_Cancelled");
  assert.equal(cancellationBucket({ cancelled: true, rto: false, pincode: true, offer: true, customer: true }), "Pincode_Nonfunctional");
  assert.equal(cancellationBucket({ cancelled: true, rto: false, pincode: true, offer: true, customer: false }), "Pincode_Nonfunctional");
  assert.equal(cancellationBucket({ cancelled: true, rto: false, pincode: false, offer: true, customer: true }), "Offer_Not_Applied");
  assert.equal(cancellationBucket({ cancelled: true, rto: false, pincode: false, offer: false, customer: true }), "Customer_Cancelled");
  assert.equal(cancellationBucket({ cancelled: true, rto: false, pincode: false, offer: false, customer: false }), "Customer_Cancelled");
  assert.equal(cancellationBucket({ cancelled: true, rto: true, pincode: true, offer: true, customer: true }), null);
  assert.match(ordersSql, /count\(\*\) filter \(where actual_is_cancelled\)::int as overall_cancelled/);
  assert.match(ordersSql, /count\(\*\) filter \(where cancelled_bucket = 'Pincode_Nonfunctional'\)/);
  assert.match(ordersSql, /payment_cohort = 'COD' and cancelled_bucket = 'Pincode_Nonfunctional'/);
  assert.match(ordersSql, /payment_cohort = 'PREPAID' and cancelled_bucket = 'Offer_Not_Applied'/);
  assert.match(ordersSql, /payment_cohort = 'PARTIALLY_PAID' and cancelled_bucket = 'Customer_Cancelled'/);
  for (const bucket of ["Customer_Cancelled", "COD_CANCELLED", "CX_NC", "Prod\/color_changeby_cx", "Offer_Not_Applied", "C2P_Cancelled", "Pincode_Nonfunctional"]) {
    assert.match(ordersSql, new RegExp(`cancelled_bucket = '${bucket}'`));
  }
  assert.equal((ordersSql.match(/'cancelledBreakdown', jsonb_build_object/g) || []).length, 4);
});

test("frontend renders an accessible expandable zero-safe breakdown", () => {
  const frontend = fs.readFileSync(path.join(__dirname, "../../frontend/founder-dashboard.html"), "utf8");
  assert.match(frontend, /<button type="button" class="kpi-card-button"/);
  assert.match(frontend, /data-breakdown-key=\"\$\{escapeHtml\(config\.breakdownStateKey\)\}/);
  assert.match(frontend, /cancelledBreakdownsExpanded/);
  assert.match(frontend, /const percentage = cancelledCount > 0 \? .* : 0;/);
  assert.match(frontend, /Pincode_Nonfunctional/);
  assert.match(frontend, /Offer_Not_Applied/);
  assert.match(frontend, /Customer_Cancelled/);
  assert.match(frontend, /COD_CANCELLED/);
  assert.match(frontend, /CX_NC/);
  assert.match(frontend, /Prod\/color_changeby_cx/);
  assert.match(frontend, /C2P_Cancelled/);
  assert.match(frontend, /state\.cancelledBreakdownsExpanded\[breakdownKey\] = !state\.cancelledBreakdownsExpanded\[breakdownKey\]/);
});
