const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const ordersSql = fs.readFileSync(path.join(__dirname, "../sql/founder_dashboard_orders.sql"), "utf8");
const factsSql = fs.readFileSync(path.join(__dirname, "../sql/report/report_order_facts.sql"), "utf8");
const tagUtilsSql = fs.readFileSync(path.join(__dirname, "../sql/report/agent_tag_utils.sql"), "utf8");

function cancellationBucket({ cancelled, rto, pincode, offer, customer }) {
  if (!cancelled || rto) return null;
  if (pincode) return "Pincode_Nonfunctional";
  if (offer) return "Offer_Not_Applied";
  if (customer) return "Customer_Cancelled";
  return "Customer_Cancelled";
}

function hasExactShopifyToken(tags, candidate) {
  return String(tags || "").split(",").some(tag => tag.trim().toLowerCase() === candidate.toLowerCase());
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
});

test("cancellation bucket priority is mutually exclusive and excludes RTO overlap", () => {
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
  assert.match(frontend, /state\.cancelledBreakdownsExpanded\[breakdownKey\] = !state\.cancelledBreakdownsExpanded\[breakdownKey\]/);
});
