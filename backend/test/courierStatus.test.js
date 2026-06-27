const test = require("node:test");
const assert = require("node:assert/strict");

const {
  getDelhiveryFinalStatus,
  getShiprocketFinalStatus,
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
