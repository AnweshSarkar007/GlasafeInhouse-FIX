const test = require("node:test");
const assert = require("node:assert/strict");

const { __test__ } = require("../services/updateMasterOrders");

test("resolveUpdateScope keeps no-arg calls as full refresh", () => {
  const scope = __test__.resolveUpdateScope(0, undefined);
  assert.equal(scope.isFullRefresh, true);
  assert.deepEqual(scope.scopedOrderIds, []);
});

test("resolveUpdateScope treats empty arrays as scoped no-op", () => {
  const scope = __test__.resolveUpdateScope(1, []);
  assert.equal(scope.isFullRefresh, false);
  assert.deepEqual(scope.scopedOrderIds, []);
});

test("resolveUpdateScope normalizes and de-duplicates scoped ids", () => {
  const scope = __test__.resolveUpdateScope(1, [" 1001 ", "1001", "", null, "1002"]);
  assert.equal(scope.isFullRefresh, false);
  assert.deepEqual(scope.scopedOrderIds, ["1001", "1002"]);
});

test("isRetryableRpcError recognizes timeout-style failures", () => {
  assert.equal(__test__.isRetryableRpcError({ code: "57014" }), true);
  assert.equal(__test__.isRetryableRpcError({ message: "statement timeout" }), true);
  assert.equal(__test__.isRetryableRpcError({ message: "duplicate key value violates unique constraint" }), false);
});
