// Safe jsdom harness for Founder Dashboard cancellation breakdown UI.
// Fetch is fully stubbed; this script does not contact Supabase or the app server.
const fs = require("fs");
const path = require("path");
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
    dailyTrend: [],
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
const fetchStub = async url => {
  const pathname = new URL(String(url), "http://localhost").pathname;
  let body = { success: true };
  if (pathname === "/api/auth/me") {
    body = { success: true, user: { employeeName: "Founder", userRole: "ADMIN", reportPermission: "FULL" } };
  } else if (pathname === "/api/founder/orders") {
    orderRequestCount += 1;
    body = orderRequestCount === 1 ? populatedDashboard : zeroSafeDashboard;
  }
  return { ok: true, status: 200, text: async () => JSON.stringify(body) };
};

async function run() {
  const dom = new JSDOM(founderHtml, {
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

  console.log("Founder UI cancellation breakdown harness passed (mouse expansion, refresh preservation, zero-safe values).");
  dom.window.close();
}

run().catch(error => {
  console.error(`Founder UI harness failed: ${error.message}`);
  process.exitCode = 1;
});
