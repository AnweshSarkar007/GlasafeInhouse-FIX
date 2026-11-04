const test = require("node:test");
const assert = require("node:assert/strict");

const {
  hasCancelledSignal,
  hasDeliveredSignal,
  isWorkspaceQueueMatch,
  matchesCourierFilter,
  normalizeCourierFilter
} = require("../services/workspaceOrderFilters");

test("stale NDR rows with delivered_date are excluded from the NDR queue", () => {
  const row = {
    current_status: "NDR 2",
    delivered_date: "2026-06-26 09:15:00"
  };

  assert.equal(hasDeliveredSignal(row), true);
  assert.equal(isWorkspaceQueueMatch(row, "NDR"), false);
});

test("open NDR rows without a delivery signal stay visible", () => {
  const row = {
    current_status: "NDR 2",
    delivered_date: null
  };

  assert.equal(hasDeliveredSignal(row), false);
  assert.equal(isWorkspaceQueueMatch(row, "NDR"), true);
});

test("cancelled NDR rows are excluded from the NDR queue", () => {
  const row = {
    current_status: "NDR 1",
    delivered_date: null,
    cancelled_at: "2026-06-29 10:30:00"
  };

  assert.equal(hasCancelledSignal(row), true);
  assert.equal(isWorkspaceQueueMatch(row, "NDR"), false);
});

test("OFD rows are excluded once delivered_date is present", () => {
  const row = {
    current_status: "OFD",
    delivered_date: "2026-06-26"
  };

  assert.equal(isWorkspaceQueueMatch(row, "OFD"), false);
});

test("cancelled OFD rows are excluded from the OFD queue", () => {
  const row = {
    current_status: "OFD",
    delivered_date: null,
    cancelled_at: "2026-06-29"
  };

  assert.equal(isWorkspaceQueueMatch(row, "OFD"), false);
});

test("courier filter matches only the selected canonical courier", () => {
  assert.equal(matchesCourierFilter("SHADOWFAX", "shadowfax"), true);
  assert.equal(matchesCourierFilter("DELHIVERY", "SHADOWFAX"), false);
  assert.equal(matchesCourierFilter("SHIPROCKET", "ALL"), true);
});

test("unsupported courier filter values safely fall back to all couriers", () => {
  assert.equal(normalizeCourierFilter("BLUEDART"), "ALL");
  assert.equal(matchesCourierFilter("DELHIVERY", "BLUEDART"), true);
});
