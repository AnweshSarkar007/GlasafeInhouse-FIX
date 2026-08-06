const test = require("node:test");
const assert = require("node:assert/strict");

const {
  matchesMultiOrderId,
  parseMultiOrderIds
} = require("../services/orderSearch");

test("parses comma, whitespace, and pasted-line multi-order searches", () => {
  assert.deepEqual(parseMultiOrderIds("#67854, 67855\n67856  67854"), ["67854", "67855", "67856"]);
});

test("keeps normal text and single-ID search behavior unchanged", () => {
  assert.deepEqual(parseMultiOrderIds("Pawan Kumar"), []);
  assert.deepEqual(parseMultiOrderIds("67854"), []);
  assert.deepEqual(parseMultiOrderIds("67854, Pawan"), []);
});

test("matches exact normalized order IDs for a multi-order search", () => {
  const ids = parseMultiOrderIds("67854, #67855");
  assert.equal(matchesMultiOrderId({ order_id_clean: "67854" }, ids), true);
  assert.equal(matchesMultiOrderId({ order_id: "#67855" }, ids), true);
  assert.equal(matchesMultiOrderId({ order_id_clean: "678540" }, ids), false);
});
