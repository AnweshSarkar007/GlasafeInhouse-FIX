const test = require("node:test");
const assert = require("node:assert/strict");

const {
  classifyMultiSearchTokens,
  matchesMultiSearchTokens
} = require("../services/orderSearch");

test("classifies comma, whitespace, and pasted-line numeric searches", () => {
  assert.deepEqual(classifyMultiSearchTokens("#67854, 67855\n67856  67854"), {
    orderIds: ["67854", "67855", "67856"],
    awbs: []
  });
});

test("keeps normal text and single-ID search behavior unchanged", () => {
  assert.equal(classifyMultiSearchTokens("Pawan Kumar"), null);
  assert.equal(classifyMultiSearchTokens("67854"), null);
  assert.equal(classifyMultiSearchTokens("67854, Pawan"), null);
});

test("matches exact normalized order IDs and AWBs for multi-token searches", () => {
  const tokens = classifyMultiSearchTokens("67854, #67855, 12345678901, 123456789012");
  assert.deepEqual(tokens, {
    orderIds: ["67854", "67855"],
    awbs: ["12345678901", "123456789012"]
  });
  assert.equal(matchesMultiSearchTokens({ order_id_clean: "67854" }, tokens), true);
  assert.equal(matchesMultiSearchTokens({ order_id: "#67855" }, tokens), true);
  assert.equal(matchesMultiSearchTokens({ awb: "12345678901" }, tokens), true);
  assert.equal(matchesMultiSearchTokens({ order_id_clean: "678540" }, tokens), false);
  assert.equal(matchesMultiSearchTokens({ awb: "123456789010" }, tokens), false);
});
