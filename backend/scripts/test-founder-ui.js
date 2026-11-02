// Safe jsdom harness for Founder Dashboard cancellation breakdowns and historical range caching.
// Fetch is fully stubbed; this script does not contact Supabase or the app server.
const fs = require("fs");
const path = require("path");
const { pathToFileURL } = require("url");
const { JSDOM } = require("jsdom");

const frontendDir = path.join(__dirname, "..", "..", "frontend");
const premiumUxJs = fs.readFileSync(path.join(frontendDir, "js", "premium-ux.js"), "utf8");
const helpersJs = fs.readFileSync(path.join(frontendDir, "js", "helpers.js"), "utf8");
const founderHtml = fs.readFileSync(path.join(frontendDir, "founder-dashboard.html"), "utf8")
  .replace(/<script src="\.\/js\/premium-ux\.js\?v=\d+"><\/script>/, `<script>${premiumUxJs}</script>`)
  .replace(/<script src="\.\/js\/helpers\.js\?v=\d+"><\/script>/, `<script>${helpersJs}</script>`);

const zeroSafeDashboard = {
  success: true,
  dashboard: {
    dateRange: { startDate: "2026-01-01", endDate: "2026-01-31", lastRefreshedAt: "2026-02-01T00:00:00Z" },
    orderVolume: { totalOrders: 4, undefinedPaymentOrders: 0 },
    prepaid: { orders: 1, orderPercent: 25, cancelled: 0, cancelledBreakdown: { pincodeNonfunctional: 0, offerNotApplied: 0, customerCancelled: 0 }, delivered: 1, rto: 0 },
    cod: { orders: 2, orderPercent: 50, confirmed: 2, c2pConverted: 0, c2pConversionPercent: 0, cancelled: 0, cancelledBreakdown: { pincodeNonfunctional: 0, offerNotApplied: 0, customerCancelled: 0 }, delivered: 1, rto: 1 },
    partiallyPaid: { orders: 1, orderPercent: 25, cancelled: 0, cancelledBreakdown: { pincodeNonfunctional: 0, offerNotApplied: 0, customerCancelled: 0 }, delivered: 1, rto: 0 },
    overall: {
      rawCancelled: 0, cancelledExcludedRto: 0, cancelledExcludedTotal: 0,
      delivered: 3, deliveredPercent: 75, cancelled: 0, cancelledPercent: 0,
      cancelledBreakdown: { pincodeNonfunctional: 0, offerNotApplied: 0, customerCancelled: 0 },
      rto: 1, rtoPercent: 25, openOrders: 0
    },
    dailyTrend: [
      { date: "2026-01-01", totalOrders: 4, prepaidOrders: 1, codOrders: 2, partiallyPaidOrders: 1, codC2pConverted: 0, codConfirmed: 2, codDelivered: 1, codCancelled: 0, codRto: 1, prepaidDelivered: 1, prepaidCancelled: 0, prepaidRto: 0, partiallyPaidDelivered: 1, partiallyPaidCancelled: 0, partiallyPaidRto: 0, overallDelivered: 3, overallCancelled: 0, overallRto: 1 },
      { date: "2026-01-02", totalOrders: 6, prepaidOrders: 3, codOrders: 2, partiallyPaidOrders: 1, codC2pConverted: 1, codConfirmed: 2, codDelivered: 1, codCancelled: 1, codRto: 0, prepaidDelivered: 2, prepaidCancelled: 1, prepaidRto: 0, partiallyPaidDelivered: 1, partiallyPaidCancelled: 0, partiallyPaidRto: 0, overallDelivered: 4, overallCancelled: 2, overallRto: 0 }
    ],
    targets: {},
    reconciliation: { paymentSplitMatches: true, overallNetMatches: true, prepaidNetMatches: true, partiallyPaidNetMatches: true, codNetMatches: true }
  }
};

const populatedDashboard = JSON.parse(JSON.stringify(zeroSafeDashboard));
populatedDashboard.dashboard.overall.cancelled = 4;
populatedDashboard.dashboard.overall.cancelledPercent = 100;
populatedDashboard.dashboard.overall.cancelledBreakdown = { pincodeNonfunctional: 1, offerNotApplied: 2, customerCancelled: 1 };
populatedDashboard.dashboard.cod.cancelled = 4;
populatedDashboard.dashboard.cod.cancelledBreakdown = { pincodeNonfunctional: 1, offerNotApplied: 2, customerCancelled: 1 };
populatedDashboard.dashboard.prepaid.cancelled = 2;
populatedDashboard.dashboard.prepaid.cancelledBreakdown = { pincodeNonfunctional: 0, offerNotApplied: 1, customerCancelled: 1 };
populatedDashboard.dashboard.partiallyPaid.cancelled = 1;
populatedDashboard.dashboard.partiallyPaid.cancelledBreakdown = { pincodeNonfunctional: 0, offerNotApplied: 0, customerCancelled: 1 };

const delay = ms => new Promise(resolve => setTimeout(resolve, ms));
const waitFor = async (predicate, timeout = 2000) => {
  const start = Date.now();
  while (Date.now() - start < timeout) {
    if (predicate()) return;
    await delay(15);
  }
  throw new Error("Timed out waiting for Founder Dashboard UI");
};

let orderRequestCount = 0;
let productRequestCount = 0;
let customerRequestCount = 0;
const fetchStub = async url => {
  const pathname = new URL(String(url), "http://localhost").pathname;
  let body = { success: true };
  if (pathname === "/api/auth/me") {
    body = { success: true, user: { employeeName: "Founder", userRole: "ADMIN", founderDashboardAccess: true, reportPermission: "FULL" } };
  } else if (pathname === "/api/founder/orders") {
    orderRequestCount += 1;
    body = orderRequestCount === 1 ? populatedDashboard : zeroSafeDashboard;
  } else if (pathname === "/api/founder/products") {
    productRequestCount += 1;
    body = { success: true, dashboard: { dateRange: {}, totals: { totalUnits: 12 }, skuSales: [{ productName: "Bottle", productSku: "B-01", qtySold: 12 }], categorySales: [{ category: "Bottles", qtySold: 8 }, { category: "Accessories", qtySold: 4 }] } };
  } else if (pathname === "/api/founder/customers") {
    customerRequestCount += 1;
    body = { success: true, dashboard: { dateRange: {}, totals: { totalCustomers: 0 }, rawAggregates: {} } };
  }
  return { ok: true, status: 200, text: async () => JSON.stringify(body) };
};

function writePreview(document, outputPath) {
  if (!outputPath) return;
  const preview = document.cloneNode(true);
  preview.querySelectorAll("script").forEach(script => script.remove());
  preview.querySelectorAll('link[rel="stylesheet"]').forEach(link => {
    link.href = pathToFileURL(path.join(frontendDir, link.getAttribute("href").split("?")[0])).href;
  });
  const tooltip = preview.getElementById("chartVolumeTooltip");
  if (tooltip?.classList.contains("visible")) {
    tooltip.style.left = "58%";
    tooltip.style.top = "38px";
  }
  const categoryTooltip = preview.getElementById("chartCategoryTooltip");
  if (categoryTooltip?.classList.contains("visible")) {
    categoryTooltip.style.left = "44%";
    categoryTooltip.style.top = "76px";
  }
  fs.writeFileSync(outputPath, `<!DOCTYPE html>\n${preview.documentElement.outerHTML}`);
}

async function run() {
  const dom = new JSDOM(founderHtml, {
    url: "http://localhost/founder-dashboard.html",
    runScripts: "dangerously",
    pretendToBeVisual: true,
    beforeParse(window) {
      window.fetch = fetchStub;
      window.requestAnimationFrame = callback => setTimeout(() => callback(Date.now()), 0);
      window.scrollTo = () => {};
    }
  });
  const { document } = dom.window;
  await waitFor(() => document.querySelector(".kpi-card-button"));

  const chartHitArea = document.querySelector("#chartVolumeSvg .chart-hit-area");
  if (!chartHitArea) throw new Error("Trend chart did not render its interactive plot");
  if (!document.querySelector("#chartVolumeShell")?.closest(".chart-panel")?.querySelector(".chart-insights")?.textContent.includes("Range total")) throw new Error("Trend insights were not rendered");
  chartHitArea.focus();
  if (!document.getElementById("chartVolumeTooltip").textContent.includes("COD Orders")) throw new Error("Trend tooltip omitted the cohort breakdown");
  chartHitArea.dispatchEvent(new dom.window.KeyboardEvent("keydown", { key: "ArrowLeft", bubbles: true }));
  if (!document.getElementById("chartVolumeTooltip").textContent.includes("01 Jan")) throw new Error("Keyboard chart exploration did not move to the previous day");
  writePreview(document, process.env.FOUNDER_PREVIEW_PATH);
  document.querySelector('#trendModeToggle button[data-mode="monthly"]').click();
  if (!document.getElementById("chartVolumeTitle").textContent.includes("Monthly") || !document.querySelector("#chartVolumeSvg .chart-hit-area")) throw new Error("Monthly trend mode did not render");
  document.querySelector('#trendModeToggle button[data-mode="daily"]').click();

  const button = document.querySelector("#rowCod .kpi-card-button");
  if (button.getAttribute("type") !== "button" || button.getAttribute("aria-expanded") !== "false") throw new Error("Overall Cancelled is not a collapsed native button");
  button.click();
  await waitFor(() => document.getElementById("codCancelledBreakdown"));
  const expandedText = document.getElementById("codCancelledBreakdown").textContent;
  if (!/Pincode_Nonfunctional\s*1.*25\.00%/.test(expandedText) || !/Offer_Not_Applied\s*2.*50\.00%/.test(expandedText)) throw new Error(`Unexpected populated breakdown: ${expandedText}`);
  document.querySelector("#rowPrepaid .kpi-card-button").click();
  await waitFor(() => document.getElementById("prepaidCancelledBreakdown"));
  if (document.querySelectorAll(".cancelled-breakdown").length !== 2) throw new Error("Cohort expansion states are not independent");

  await waitFor(() => document.getElementById("queryState")?.textContent === "Up to date");
  document.getElementById("refreshBtn").click();
  await delay(100);
  await waitFor(() => orderRequestCount >= 2 && document.getElementById("codCancelledBreakdown")?.textContent.includes("0.00%"));
  const zeroText = document.getElementById("codCancelledBreakdown").textContent;
  const expandedButtons = [...document.querySelectorAll(".kpi-card-button")].filter(candidate => candidate.getAttribute("aria-expanded") === "true");
  if (!/Pincode_Nonfunctional\s*0.*0\.00%/.test(zeroText) || expandedButtons.length !== 2) throw new Error(`Zero-safe refresh or expansion preservation failed: ${zeroText}`);

  const selectMonth = month => document.querySelector(`#monthTabs button[data-month="${month}"]`).click();
  selectMonth(1);
  await waitFor(() => orderRequestCount === 3 && document.getElementById("queryState")?.textContent === "Up to date");
  selectMonth(2);
  await waitFor(() => orderRequestCount === 4 && document.getElementById("queryState")?.textContent === "Up to date");
  selectMonth(1);
  await waitFor(() => document.getElementById("queryState")?.textContent === "Up to date");
  if (orderRequestCount !== 4) throw new Error("Revisiting historical Orders range made a request");
  document.getElementById("refreshBtn").click();
  await waitFor(() => orderRequestCount === 5 && document.getElementById("queryState")?.textContent === "Up to date");
  selectMonth(2);
  selectMonth(1);
  if (orderRequestCount !== 5) throw new Error("Refreshed historical Orders range was not cached");

  document.querySelector('[data-section="products"]').click();
  await waitFor(() => productRequestCount === 1 && document.getElementById("productsQueryState")?.textContent === "Up to date");
  const categorySlice = document.querySelector('#chartCategorySvg [data-slice-index="0"]');
  if (!categorySlice || document.querySelectorAll("#legendCategory .category-legend-row").length !== 2) throw new Error("Category chart or breakdown did not render");
  if (document.getElementById("chartCategoryTooltip").parentElement !== categorySlice.closest(".chart-panel")) throw new Error("Category tooltip is confined to the donut plot");
  categorySlice.dispatchEvent(new dom.window.MouseEvent("mouseenter", { bubbles: true }));
  if (document.querySelector("[data-category-center-label]")?.textContent !== "Bottles") throw new Error("Category hover did not update the donut center");
  writePreview(document, process.env.FOUNDER_PREVIEW_PRODUCTS_PATH);
  categorySlice.dispatchEvent(new dom.window.MouseEvent("mouseleave", { bubbles: true }));
  document.querySelector('#productsMonthTabs button[data-month="2"]').click();
  await waitFor(() => productRequestCount === 2 && document.getElementById("productsQueryState")?.textContent === "Up to date");
  document.querySelector('#productsMonthTabs button[data-month="1"]').click();
  await waitFor(() => document.getElementById("productsQueryState")?.textContent === "Up to date");
  if (productRequestCount !== 2) throw new Error("Revisiting historical Products range made a request");

  document.querySelector('[data-section="customers"]').click();
  await waitFor(() => customerRequestCount === 1 && document.getElementById("customersQueryState")?.textContent === "Up to date");
  document.querySelector('#customersMonthTabs button[data-month="2"]').click();
  await waitFor(() => customerRequestCount === 2 && document.getElementById("customersQueryState")?.textContent === "Up to date");
  document.querySelector('#customersMonthTabs button[data-month="1"]').click();
  await waitFor(() => document.getElementById("customersQueryState")?.textContent === "Up to date");
  if (customerRequestCount !== 2) throw new Error("Revisiting historical Customers range made a request");

  console.log("Founder UI harness passed (chart exploration, category hover, cancellation breakdowns, refresh, historical range cache).");
  dom.window.close();
}

run().catch(error => {
  console.error(`Founder UI harness failed: ${error.message}`);
  process.exitCode = 1;
});
