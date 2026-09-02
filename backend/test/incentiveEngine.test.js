const test = require("node:test");
const assert = require("node:assert/strict");

const {
  DEFAULT_INCENTIVE_SETTINGS,
  progressiveSlabAmount,
  computeAbcIncentive,
  computeCsCodIncentive,
  computeOpsNdrIncentive
} = require("../services/incentiveEngine");

const thresholds = [350000, 750000, 1000000, 1300000];
const rates = [0, 1, 2, 3, 5];

test("progressive ABC headline example applies each marginal band", () => {
  const result = progressiveSlabAmount(1300000, thresholds, rates);
  assert.equal(result.total, 18000);
  assert.deepEqual(result.touchedIndices, [0, 1, 2, 3]);
  assert.deepEqual(result.breakdown.map(band => [band.amountInBand, band.rate, band.earned]), [
    [350000, 0, 0],
    [400000, 1, 4000],
    [250000, 2, 5000],
    [300000, 3, 9000]
  ]);
});

test("ABC removes GST before progressive slab calculation", () => {
  const result = computeAbcIncentive(DEFAULT_INCENTIVE_SETTINGS, [
    { agent_user_id: "abc-1", agent_name: "ABC Agent", netValue: 1534000 }
  ]);
  assert.equal(result.agents[0].exGstValue, 1300000);
  assert.equal(result.agents[0].share, 18000);
});

test("ABC has no incentive through the first threshold", () => {
  const result = progressiveSlabAmount(350000, thresholds, rates);
  assert.equal(result.total, 0);
  assert.equal(result.breakdown.length, 1);
  assert.deepEqual(result.touchedIndices, [0]);
});

test("ABC incentive starts at 3.5 lakh", () => {
  const result = progressiveSlabAmount(350001, thresholds, rates);
  assert.equal(result.total, 0.01);
  assert.deepEqual(result.breakdown.map(band => [band.amountInBand, band.rate]), [[350000, 0], [1, 1]]);
  assert.deepEqual(result.touchedIndices, [0, 1]);
});

test("progressive slab calculation returns no payout for zero value", () => {
  assert.deepEqual(progressiveSlabAmount(0, thresholds, rates), {
    total: 0,
    breakdown: [],
    touchedIndices: []
  });
});

test("progressive ABC slabs apply the top rate above the final threshold", () => {
  const result = progressiveSlabAmount(2000000, thresholds, rates);
  assert.equal(result.total, 53000);
  assert.equal(result.breakdown.at(-1).amountInBand, 700000);
  assert.equal(result.breakdown.at(-1).rate, 5);
  assert.equal(result.breakdown.at(-1).earned, 35000);
});

test("COD confirmation payout uses the six-band inclusive ladder", () => {
  const cases = [
    [2, 12], [3, 12], [3.5, 10], [4, 10], [5, 7], [5.99, 7],
    [6, 7], [7, 4], [8, 4], [9, 2], [10, 2], [10.01, 0]
  ];
  for (const [codRtoPct, expectedRate] of cases) {
    const result = computeCsCodIncentive(DEFAULT_INCENTIVE_SETTINGS, {
      codRtoPct,
      totalCodConfirmed: 1,
      c2pCount: 0,
      csAvgCsat: 5
    }, [{ agent_user_id: "cod-1", agent_name: "COD Agent" }]);
    assert.equal(result.rate, expectedRate, `unexpected rate at ${codRtoPct}% RTO`);
  }
});

test("OPS + NDR/RTO uses the fixed monthly pool ladder", () => {
  const agents = [
    { agent_user_id: "ops-1", agent_name: "OPS One" },
    { agent_user_id: "ops-2", agent_name: "OPS Two" }
  ];
  const cases = [
    [1, 20000], [3, 20000], [3.5, 16000], [4, 16000],
    [5, 12000], [6, 12000], [7, 8000], [8, 8000],
    [9, 4000], [10, 4000], [10.01, 0]
  ];
  for (const [rtoOutcomePct, expectedPool] of cases) {
    const result = computeOpsNdrIncentive(DEFAULT_INCENTIVE_SETTINGS, { rtoOutcomePct }, agents);
    assert.equal(result.totalPool, expectedPool, `unexpected pool at ${rtoOutcomePct}% RTO`);
  }
  const result = computeOpsNdrIncentive(DEFAULT_INCENTIVE_SETTINGS, { rtoOutcomePct: 3.5 }, agents);
  assert.equal(result.perAgent, 8000);
  assert.deepEqual(result.agents.map(agent => agent.share), [8000, 8000]);
  assert.equal(result.bands[0].value, 20000);
  assert.equal(result.bands.at(-1).value, 0);
});
