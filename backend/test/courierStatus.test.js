const test = require("node:test");
const assert = require("node:assert/strict");

const {
  getDelhiveryFinalStatus,
  getShadowfaxFinalStatus,
  getShiprocketFinalStatus,
  getUnmappedShadowfaxStatus,
  isDelhiveryTerminalStatus,
  normalizeStatus
} = require("../services/courierStatus");

test("normalizeStatus trims and uppercases status text", () => {
  assert.equal(normalizeStatus("  rto delivered "), "RTO DELIVERED");
});

test("delhivery mapping preserves RTO states", () => {
  assert.equal(getDelhiveryFinalStatus("RETURNED_TO_ORIGIN"), "RTO");
  assert.equal(getDelhiveryFinalStatus("RETURNING_TO_ORIGIN"), "RTO In Transit");
  assert.equal(getDelhiveryFinalStatus("LOST"), "RTO");
  assert.equal(isDelhiveryTerminalStatus("DELIVERED"), true);
});

test("shiprocket mapping treats return states as RTO", () => {
  assert.equal(getShiprocketFinalStatus("RETURN DELIVERED"), "RTO");
  assert.equal(getShiprocketFinalStatus("RTO DELIVERED"), "RTO");
  assert.equal(getShiprocketFinalStatus("RTO ACKNOWLEDGED"), "RTO In Transit");
  assert.equal(getShiprocketFinalStatus("RETURN PENDING"), "RTO In Transit");
  assert.equal(getShiprocketFinalStatus("RTO NDR"), "RTO In Transit");
});

test("Shadowfax sample statuses map into shared delivery states", () => {
  assert.equal(getShadowfaxFinalStatus({ status: "New" }), "READY_FOR_PICKUP");
  assert.equal(getShadowfaxFinalStatus({ status: "In Manifest" }), "IN TRANSIT");
  assert.equal(getShadowfaxFinalStatus({ status: "Received at Hub" }), "IN TRANSIT");
  assert.equal(getShadowfaxFinalStatus({ status: "Delivered" }), "DELIVERED");
  assert.equal(getShadowfaxFinalStatus({ status: "unknown", rtoDate: "2026-11-04T00:00:00Z" }), "RTO");
  assert.equal(getUnmappedShadowfaxStatus({ status: "Unfamiliar Status", orderStatus: "In Transit" }), true);
  assert.equal(getUnmappedShadowfaxStatus({ status: "Unfamiliar Status", deliveryDate: "2026-11-04T00:00:00Z" }), true);
  assert.equal(getUnmappedShadowfaxStatus({ status: "In Manifest", orderStatus: "In Transit" }), false);
});
