const reportEngine = require("./reportEngine");

const PNL_PACKAGING_RATES = {
  "1": 10,
  "2": 15,
  "3": 15,
  "4plus": 21,
  unknown: 0
};

function toNumericOrZero(value) {
  const num = Number(value);
  return Number.isFinite(num) ? num : 0;
}

function toNumericOrNull(value) {
  const num = Number(value);
  return Number.isFinite(num) ? num : null;
}

function buildPackagingBuckets(qtyBuckets) {
  const bucketMap = new Map((Array.isArray(qtyBuckets) ? qtyBuckets : []).map(bucket => [String(bucket.bucket || ""), bucket]));
  return ["1", "2", "3", "4plus", "unknown"].map(bucketKey => {
    const source = bucketMap.get(bucketKey) || {};
    const orders = toNumericOrZero(source.orders);
    const pieces = toNumericOrZero(source.pieces);
    const rate = toNumericOrZero(PNL_PACKAGING_RATES[bucketKey]);
    return {
      bucket: bucketKey,
      label: bucketKey === "1"
        ? "1 pc"
        : bucketKey === "2"
          ? "2 pcs"
          : bucketKey === "3"
            ? "3 pcs"
            : bucketKey === "4plus"
              ? "4+ pcs"
              : "No SKU qty",
      orders,
      pieces,
      rate,
      total: orders * rate
    };
  });
}

function derivePnlSummary(metrics = {}, inputs = null) {
  const orders = metrics.orders || {};
  const sales = metrics.sales || {};
  const pieces = metrics.pieces || {};
  const normalizedInputs = inputs || {};
  const packagingBuckets = buildPackagingBuckets(metrics.qtyBuckets);
  const packagingCost = packagingBuckets.reduce((sum, bucket) => sum + bucket.total, 0);
  const adSpends = toNumericOrZero(normalizedInputs.adSpendsGoogle) + toNumericOrZero(normalizedInputs.adSpendsMeta);
  const shippingCharges = toNumericOrZero(normalizedInputs.shippingChargesShiprocket)
    + toNumericOrZero(normalizedInputs.shippingChargesDelhivery)
    + toNumericOrZero(normalizedInputs.shippingChargesShadowfax);
  const totalIndirectExp =
    toNumericOrZero(normalizedInputs.shiprocketPlatformFees) +
    toNumericOrZero(normalizedInputs.shopifyCommission) +
    toNumericOrZero(normalizedInputs.shopifyPlatformFees) +
    toNumericOrZero(normalizedInputs.shopifyAppsFees) +
    toNumericOrZero(normalizedInputs.gokwikCommission) +
    toNumericOrZero(normalizedInputs.gokwikEngageFees) +
    toNumericOrZero(normalizedInputs.gokwikEngageMarketing) +
    packagingCost +
    toNumericOrZero(normalizedInputs.marketingTeamExpense) +
    toNumericOrZero(normalizedInputs.abandonedCartClosingTeam) +
    toNumericOrZero(normalizedInputs.shootCost) +
    toNumericOrZero(normalizedInputs.agencyCost);
  const basicSales = toNumericOrZero(sales.basicSales);
  const contribution = basicSales
    - toNumericOrZero(normalizedInputs.costOfProduct)
    - adSpends
    - shippingCharges;
  const platformLevelPerformance = contribution - totalIndirectExp;
  const websiteTeamCost = toNumericOrZero(normalizedInputs.websiteTeamCost);
  const finalPerformance = platformLevelPerformance - websiteTeamCost;
  const denominatorForMer = adSpends + totalIndirectExp;
  const bleedOnSalesPct = basicSales > 0 ? (platformLevelPerformance / basicSales) * 100 : null;
  const mer = denominatorForMer > 0 ? basicSales / denominatorForMer : null;
  const totalSalesAfterCancellations = toNumericOrZero(
    sales.totalSalesAfterCancellations ?? sales.totalSalesNet
  );
  const deliveredOrders = toNumericOrZero(orders.delivered);
  const aov = deliveredOrders > 0
    ? toNumericOrZero(sales.deliveredSales) / deliveredOrders
    : null;

  return {
    orders: {
      total: toNumericOrZero(orders.total),
      cancelled: toNumericOrZero(orders.cancelled),
      delivered: toNumericOrZero(orders.delivered),
      rto: toNumericOrZero(orders.rto),
      netOrders: toNumericOrZero(orders.netOrders)
    },
    sales: {
      totalSalesAfterCancellations,
      totalSalesNet: totalSalesAfterCancellations,
      deliveredSales: toNumericOrZero(sales.deliveredSales),
      deliveredGst: toNumericOrZero(sales.deliveredGst),
      basicSales
    },
    pieces: {
      totalPiecesSold: toNumericOrZero(pieces.totalPiecesSold)
    },
    directCosts: {
      costOfProduct: toNumericOrZero(normalizedInputs.costOfProduct),
      adSpends,
      shippingCharges
    },
    indirectCosts: {
      shiprocketPlatformFees: toNumericOrZero(normalizedInputs.shiprocketPlatformFees),
      shopifyCommission: toNumericOrZero(normalizedInputs.shopifyCommission),
      shopifyPlatformFees: toNumericOrZero(normalizedInputs.shopifyPlatformFees),
      shopifyAppsFees: toNumericOrZero(normalizedInputs.shopifyAppsFees),
      gokwikCommission: toNumericOrZero(normalizedInputs.gokwikCommission),
      gokwikEngageFees: toNumericOrZero(normalizedInputs.gokwikEngageFees),
      gokwikEngageMarketing: toNumericOrZero(normalizedInputs.gokwikEngageMarketing),
      packagingCost,
      marketingTeamExpense: toNumericOrZero(normalizedInputs.marketingTeamExpense),
      abandonedCartClosingTeam: toNumericOrZero(normalizedInputs.abandonedCartClosingTeam),
      shootCost: toNumericOrZero(normalizedInputs.shootCost),
      agencyCost: toNumericOrZero(normalizedInputs.agencyCost)
    },
    packagingBuckets,
    calculations: {
      totalIndirectExp,
      contribution,
      platformLevelPerformance,
      websiteTeamCost,
      finalPerformance,
      bleedOnSalesPct,
      mer,
      aov
    }
  };
}

function resolveMarketingSpendBasis({ monthKey, todayIstDateKey, totalSpend }) {
  const currentMonthKey = String(todayIstDateKey || reportEngine.todayIst()).slice(0, 7);
  const isCurrentMonth = String(monthKey || "") === currentMonthKey;
  if (!Number.isFinite(totalSpend) || totalSpend < 0) {
    return {
      prorated: false,
      factor: null,
      daysElapsed: null,
      daysInMonth: null,
      effectiveSpend: null
    };
  }

  const [yearStr, monthStr] = String(monthKey || "").split("-");
  const year = Number(yearStr);
  const month = Number(monthStr);
  if (!year || !month) {
    return {
      prorated: false,
      factor: 1,
      daysElapsed: null,
      daysInMonth: null,
      effectiveSpend: totalSpend
    };
  }

  const daysInMonth = new Date(Date.UTC(year, month, 0)).getUTCDate();
  const todayDay = Number(String(todayIstDateKey || reportEngine.todayIst()).slice(8, 10));
  const daysElapsed = Number.isFinite(todayDay) && todayDay > 0 ? Math.min(todayDay, daysInMonth) : null;
  const factor = isCurrentMonth && daysElapsed ? daysElapsed / daysInMonth : 1;
  return {
    prorated: Boolean(isCurrentMonth && daysElapsed && daysElapsed < daysInMonth),
    factor,
    daysElapsed,
    daysInMonth,
    effectiveSpend: Number((totalSpend * factor).toFixed(2))
  };
}

function deriveMarketingOverview({
  inputs = null,
  customersDashboard = null,
  pnlMetrics = null,
  pnlSummary = null,
  monthKey = "",
  todayIstDateKey = reportEngine.todayIst()
} = {}) {
  const normalizedInputs = inputs || null;
  const summary = pnlSummary || derivePnlSummary(pnlMetrics || {}, normalizedInputs);
  const spend = {
    metaSpend: normalizedInputs && normalizedInputs.adSpendsMeta !== null && normalizedInputs.adSpendsMeta !== undefined
      ? toNumericOrNull(normalizedInputs.adSpendsMeta)
      : null,
    googleSpend: normalizedInputs && normalizedInputs.adSpendsGoogle !== null && normalizedInputs.adSpendsGoogle !== undefined
      ? toNumericOrNull(normalizedInputs.adSpendsGoogle)
      : null
  };
  const spendPresent = spend.metaSpend !== null || spend.googleSpend !== null;
  spend.totalSpend = spendPresent
    ? Number(((spend.metaSpend || 0) + (spend.googleSpend || 0)).toFixed(2))
    : null;

  const spendBasis = resolveMarketingSpendBasis({
    monthKey,
    todayIstDateKey,
    totalSpend: spend.totalSpend
  });
  const effectiveSpend = spendBasis.effectiveSpend;
  const pnlSales = toNumericOrNull(summary?.sales?.deliveredSales);
  const roas = Number.isFinite(effectiveSpend) && effectiveSpend > 0 && Number.isFinite(pnlSales)
    ? pnlSales / effectiveSpend
    : null;
  const mer = Number.isFinite(summary?.calculations?.mer) ? Number(summary.calculations.mer) : null;

  const totals = customersDashboard?.totals || {};
  const totalCustomers = toNumericOrNull(totals.totalCustomers);
  const newCustomers = toNumericOrNull(totals.newCustomers);
  const returningCustomers = toNumericOrNull(totals.returningCustomers);
  const returnPct = Number.isFinite(totalCustomers) && totalCustomers > 0 && Number.isFinite(returningCustomers)
    ? (returningCustomers * 100) / totalCustomers
    : null;
  const cac = Number.isFinite(effectiveSpend) && effectiveSpend > 0 && Number.isFinite(newCustomers) && newCustomers > 0
    ? effectiveSpend / newCustomers
    : null;

  return {
    spend,
    spendBasis,
    roas,
    mer,
    cac,
    customers: {
      totalCustomers,
      newCustomers,
      returningCustomers,
      returnPct
    }
  };
}

module.exports = {
  PNL_PACKAGING_RATES,
  buildPackagingBuckets,
  deriveMarketingOverview,
  derivePnlSummary,
  resolveMarketingSpendBasis,
  __test__: {
    toNumericOrZero,
    toNumericOrNull
  }
};
