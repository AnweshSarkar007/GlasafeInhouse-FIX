const test = require("node:test");
const assert = require("node:assert/strict");

const {
  DEFAULT_INCENTIVE_SETTINGS,
  progressiveSlabAmount,
  computeAbcIncentive,
  computeCsCodIncentive,
  computeOpsNdrIncentive
} = require("../services/incentiveEngine");

const thresholds = [500000, 750000, 1000000, 1300000];
const rates = [0.5, 1, 2, 3, 5];

test("progressive ABC headline example applies each marginal band", () => {
  const result = progressiveSlabAmount(1300000, thresholds, rates);
  assert.equal(result.total, 19000);
  assert.deepEqual(result.touchedIndices, [0, 1, 2, 3]);
  assert.deepEqual(result.breakdown.map(band => [band.amountInBand, band.rate, band.earned]), [
    [500000, 0.5, 2500],
    [250000, 1, 2500],
    [250000, 2, 5000],
    [300000, 3, 9000]
  ]);
});

test("ABC removes GST before progressive slab calculation", () => {
  const result = computeAbcIncentive(DEFAULT_INCENTIVE_SETTINGS, [
    { agent_user_id: "abc-1", agent_name: "ABC Agent", netValue: 1534000 }
  ]);
  assert.equal(result.agents[0].exGstValue, 1300000);
  assert.equal(result.agents[0].share, 19000);
});

test("ABC exactly at first threshold stays entirely in band one", () => {
  const result = progressiveSlabAmount(500000, thresholds, rates);
  assert.equal(result.total, 2500);
  assert.equal(result.breakdown.length, 1);
  assert.deepEqual(result.touchedIndices, [0]);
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
  assert.equal(result.total, 54000);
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
    [1, 15000], [1.5, 15000], [1.8, 12000], [2.3, 9000],
    [2.8, 6000], [3.2, 3000], [3.5, 3000], [4, 0]
  ];
  for (const [rtoOutcomePct, expectedPool] of cases) {
    const result = computeOpsNdrIncentive(DEFAULT_INCENTIVE_SETTINGS, { rtoOutcomePct }, agents);
    assert.equal(result.totalPool, expectedPool, `unexpected pool at ${rtoOutcomePct}% RTO`);
  }
  const result = computeOpsNdrIncentive(DEFAULT_INCENTIVE_SETTINGS, { rtoOutcomePct: 1.8 }, agents);
  assert.equal(result.perAgent, 6000);
  assert.deepEqual(result.agents.map(agent => agent.share), [6000, 6000]);
  assert.equal(result.bands[0].value, 15000);
  assert.equal(result.bands.at(-1).value, 0);
});
