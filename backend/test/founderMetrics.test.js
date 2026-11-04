const test = require("node:test");
const assert = require("node:assert/strict");

const {
  deriveMarketingOverview,
  derivePnlSummary
} = require("../services/founderMetrics");

test("derivePnlSummary computes packaging, bleed, MER, and delivered-order AOV", () => {
  const summary = derivePnlSummary(
    {
      orders: { total: 5, cancelled: 1, delivered: 3, rto: 1, netOrders: 4 },
      sales: { totalSalesAfterCancellations: 400, totalSalesNet: 450, deliveredSales: 300, deliveredGst: 54, basicSales: 246 },
      pieces: { totalPiecesSold: 6 },
      qtyBuckets: [
        { bucket: "1", orders: 2, pieces: 2 },
        { bucket: "4plus", orders: 1, pieces: 5 },
        { bucket: "unknown", orders: 1, pieces: 0 }
      ]
    },
    {
      costOfProduct: 50,
      adSpendsGoogle: 20,
      adSpendsMeta: 10,
      shippingChargesShiprocket: 5,
      shippingChargesDelhivery: 5,
      shippingChargesShadowfax: 5,
      shiprocketPlatformFees: 1,
      shopifyCommission: 2,
      shopifyPlatformFees: 3,
      shopifyAppsFees: 4,
      gokwikCommission: 5,
      gokwikEngageFees: 6,
      gokwikEngageMarketing: 7,
      marketingTeamExpense: 8,
      abandonedCartClosingTeam: 9,
      shootCost: 10,
      agencyCost: 11,
      websiteTeamCost: 12
    }
  );

  assert.deepEqual(summary.packagingBuckets.map(bucket => bucket.bucket), ["1", "2", "3", "4plus", "unknown"]);
  assert.equal(summary.indirectCosts.packagingCost, 41);
  assert.equal(summary.calculations.totalIndirectExp, 107);
  assert.equal(summary.directCosts.shippingCharges, 15);
  assert.equal(summary.calculations.contribution, 151);
  assert.equal(summary.calculations.platformLevelPerformance, 44);
  assert.equal(summary.calculations.finalPerformance, 32);
  assert.equal(summary.sales.totalSalesAfterCancellations, 400);
  assert.equal(summary.sales.totalSalesNet, 400);
  assert.equal(summary.calculations.aov, 100);
  assert.ok(Math.abs(summary.calculations.bleedOnSalesPct - 19.91869918699187) < 1e-12);
  assert.ok(Math.abs(summary.calculations.mer - 1.7956204379562044) < 1e-12);
});

test("derivePnlSummary leaves AOV empty when there are no delivered orders", () => {
  const summary = derivePnlSummary({
    orders: { total: 2, delivered: 0 },
    sales: { deliveredSales: 0 }
  });

  assert.equal(summary.calculations.aov, null);
});

test("deriveMarketingOverview prorates current-month spend and keeps return pct on customers", () => {
  const overview = deriveMarketingOverview({
    monthKey: "2026-07",
    todayIstDateKey: "2026-07-07",
    inputs: {
      adSpendsMeta: 3000,
      adSpendsGoogle: 1000
    },
    customersDashboard: {
      totals: {
        totalCustomers: 25,
        newCustomers: 15,
        returningCustomers: 10
      }
    },
    pnlSummary: {
      sales: { deliveredSales: 300 },
      calculations: { mer: 2.5 }
    }
  });

  assert.equal(overview.spend.metaSpend, 3000);
  assert.equal(overview.spend.googleSpend, 1000);
  assert.equal(overview.spend.totalSpend, 4000);
  assert.equal(overview.spendBasis.prorated, true);
  assert.ok(Math.abs(overview.spendBasis.factor - (7 / 31)) < 1e-12);
  assert.ok(Math.abs(overview.spendBasis.effectiveSpend - 903.23) < 0.01);
  assert.ok(Math.abs(overview.roas - (300 / 903.23)) < 0.001);
  assert.equal(overview.mer, 2.5);
  assert.ok(Math.abs(overview.cac - (903.23 / 15)) < 0.01);
  assert.equal(overview.customers.returnPct, 40);
});

test("deriveMarketingOverview null-guards missing inputs and customers", () => {
  const overview = deriveMarketingOverview({
    monthKey: "2026-05",
    todayIstDateKey: "2026-07-07",
    inputs: null,
    customersDashboard: null,
    pnlSummary: {
      sales: { deliveredSales: 300 },
      calculations: { mer: 1.5 }
    }
  });

  assert.equal(overview.spend.metaSpend, null);
  assert.equal(overview.spend.googleSpend, null);
  assert.equal(overview.spend.totalSpend, null);
  assert.equal(overview.spendBasis.effectiveSpend, null);
  assert.equal(overview.roas, null);
  assert.equal(overview.cac, null);
  assert.equal(overview.customers.totalCustomers, null);
  assert.equal(overview.customers.returnPct, null);
});
