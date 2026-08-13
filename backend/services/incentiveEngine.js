const DEFAULT_INCENTIVE_SETTINGS = {
  abc_slab1_max: 500000,
  abc_slab2_max: 750000,
  abc_slab3_max: 1000000,
  abc_slab4_max: 1300000,
  abc_slab_pct_1: 0.5,
  abc_slab_pct_2: 1,
  abc_slab_pct_3: 2,
  abc_slab_pct_4: 3,
  abc_slab_pct_5: 5,
  abc_gst_pct: 18,
  // Legacy OPS settings remain for saved-row/API compatibility; the engine
  // now uses the fixed monthly pool ladder below.
  ops_ndr_per_agent_base: 40000,
  ops_ndr_rto_band2_max: 1.5,
  ops_ndr_rto_band3_max: 2,
  ops_ndr_rto_band4_max: 2.5,
  ops_ndr_rto_band5_max: 3,
  ops_ndr_rto_band6_max: 3.5,
  ops_ndr_pool_band1: 15000,
  ops_ndr_pool_band2: 12000,
  ops_ndr_pool_band3: 9000,
  ops_ndr_pool_band4: 6000,
  ops_ndr_pool_band5: 3000,
  ops_ndr_pool_band6: 0,
  ops_ndr_factor_band1: 100,
  ops_ndr_factor_band2: 95,
  ops_ndr_factor_band3: 90,
  ops_ndr_factor_band4: 80,
  ops_ndr_factor_band5: 0,
  cod_rto_band1_max: 3,
  cod_rto_band2_max: 4,
  cod_rto_band3_max: 6,
  cod_rto_band4_max: 8,
  cod_rto_band5_max: 10,
  cod_rate_band1: 12,
  cod_rate_band2: 10,
  cod_rate_band3: 7,
  cod_rate_band4: 4,
  cod_rate_band5: 2,
  cod_rate_band6: 0,
  cod_c2p_rate: 30,
  csat_band1_min: 4.5,
  csat_band2_min: 4.2,
  csat_band3_min: 4,
  csat_factor_band1: 100,
  csat_factor_band2: 75,
  csat_factor_band3: 50,
  csat_factor_band4: 0
};

const num = value => Number.isFinite(Number(value)) ? Number(value) : 0;

// thresholds ascending; values.length === thresholds.length + 1 (last value has no upper bound)
function bandsWithMax(thresholds, values) {
  return values.map((value, i) => ({ max: thresholds[i] ?? null, value }));
}
function pickBelow(amount, thresholds) {
  for (let i = 0; i < thresholds.length; i++) if (amount < thresholds[i]) return i;
  return thresholds.length;
}

// Progressive/marginal slab math: each band is priced at its own rate.
function progressiveSlabAmount(amount, thresholds, rates) {
  let remaining = num(amount);
  let lowerBound = 0;
  let total = 0;
  const breakdown = [];
  const touchedIndices = [];
  for (let i = 0; i < rates.length && remaining > 0; i += 1) {
    const upperBound = thresholds[i] ?? Infinity;
    const amountInBand = Math.max(0, Math.min(remaining, upperBound - lowerBound));
    if (amountInBand > 0) {
      const earned = amountInBand * rates[i] / 100;
      total += earned;
      breakdown.push({ index: i, min: lowerBound, max: thresholds[i] ?? null, rate: rates[i], amountInBand, earned });
      touchedIndices.push(i);
      remaining -= amountInBand;
    }
    lowerBound = upperBound;
  }
  return { total, breakdown, touchedIndices };
}
function pickAtMost(amount, thresholds) {
  for (let i = 0; i < thresholds.length; i++) if (amount <= thresholds[i]) return i;
  return thresholds.length;
}

// thresholds descending; values.length === thresholds.length + 1 (last value has no lower bound)
function bandsWithMin(thresholds, values) {
  return values.map((value, i) => ({ min: thresholds[i] ?? null, value }));
}
function pickAtLeast(amount, thresholds) {
  for (let i = 0; i < thresholds.length; i++) if (amount >= thresholds[i]) return i;
  return thresholds.length;
}

const roster = agents => (Array.isArray(agents) ? agents : []).map(agent => ({
  agent_user_id: agent.agent_user_id,
  agent_name: agent.agent_name || agent.employee_name || "Unknown",
  assignment_id: agent.assignment_id || null,
  share: null
}));
const distribute = (pool, agents) => {
  const rows = roster(agents);
  const perAgent = rows.length ? pool / rows.length : null;
  return { agentCount: rows.length, perAgent, agents: rows.map(agent => ({ ...agent, share: perAgent })) };
};

// Each ABC agent must hit their own target: their own net sales (delivered orders only, no
// cancelled/RTO) is checked against the slab thresholds independently, so a slow month for one
// agent doesn't get propped up — or held back — by what the rest of the team sold.
function computeAbcIncentive(settings, abcAgents) {
  const thresholds = [num(settings.abc_slab1_max), num(settings.abc_slab2_max), num(settings.abc_slab3_max), num(settings.abc_slab4_max)];
  const pcts = [num(settings.abc_slab_pct_1), num(settings.abc_slab_pct_2), num(settings.abc_slab_pct_3), num(settings.abc_slab_pct_4), num(settings.abc_slab_pct_5)];
  const gstPct = num(settings.abc_gst_pct);
  const bands = bandsWithMax(thresholds, pcts);
  const rows = roster(abcAgents);
  const agents = rows.map((row, i) => {
    const individualValue = num((abcAgents || [])[i]?.netValue); // gross, GST-inclusive
    const exGstValue = individualValue * 100 / (100 + gstPct);
    const { total, breakdown, touchedIndices } = progressiveSlabAmount(exGstValue, thresholds, pcts);
    return { ...row, individualValue, exGstValue, breakdown, activeIndices: touchedIndices, activeIndex: touchedIndices, share: total };
  });
  const totalPool = agents.reduce((sum, agent) => sum + agent.share, 0);
  return {
    bands,
    gstPct,
    totalPool,
    splitMethod: "individual-target",
    agentCount: agents.length,
    perAgent: null,
    agents
  };
}

function computeOpsNdrIncentive(settings, { rtoOutcomePct, totalOrders = 0, ofdOrders = 0, rtoOrders = 0 }, opsNdrAgents) {
  const rto = num(rtoOutcomePct);
  const thresholds = [
    num(settings.ops_ndr_rto_band2_max),
    num(settings.ops_ndr_rto_band3_max),
    num(settings.ops_ndr_rto_band4_max),
    num(settings.ops_ndr_rto_band5_max),
    num(settings.ops_ndr_rto_band6_max)
  ];
  const pools = [
    num(settings.ops_ndr_pool_band1),
    num(settings.ops_ndr_pool_band2),
    num(settings.ops_ndr_pool_band3),
    num(settings.ops_ndr_pool_band4),
    num(settings.ops_ndr_pool_band5),
    num(settings.ops_ndr_pool_band6)
  ];
  const activeIndex = pickAtMost(rto, thresholds);
  const totalPool = pools[activeIndex];
  const targetMax = thresholds[activeIndex] ?? null;
  const targetLabel = targetMax == null
    ? `Above ${thresholds[thresholds.length - 1]}%`
    : `≤ ${targetMax}%`;
  return {
    metric: { actualPct: rto, totalOrders: num(totalOrders), ofdOrders: num(ofdOrders), rtoOrders: num(rtoOrders) },
    actualRtoPct: rto,
    ofdOrders: num(ofdOrders),
    rtoOrders: num(rtoOrders),
    targetMax,
    targetLabel,
    activeIndex,
    bands: bandsWithMax(thresholds, pools),
    totalPool,
    ...distribute(totalPool, opsNdrAgents)
  };
}

function computeCsCodIncentive(settings, { codRtoPct, totalCodConfirmed, c2pCount, c2pAgentCounts = {}, csAvgCsat }, csCodAgents) {
  const rto = num(codRtoPct);
  const rateThresholds = [
    num(settings.cod_rto_band1_max), num(settings.cod_rto_band2_max), num(settings.cod_rto_band3_max),
    num(settings.cod_rto_band4_max), num(settings.cod_rto_band5_max)
  ];
  const rates = [
    num(settings.cod_rate_band1), num(settings.cod_rate_band2), num(settings.cod_rate_band3),
    num(settings.cod_rate_band4), num(settings.cod_rate_band5), num(settings.cod_rate_band6)
  ];
  const rateIndex = pickAtMost(rto, rateThresholds);
  const rate = rates[rateIndex];
  const confirmedCount = num(totalCodConfirmed);
  const c2pTotal = num(c2pCount);
  const c2pRate = num(settings.cod_c2p_rate);
  const confirmationGenerated = rate * confirmedCount;
  const c2pGenerated = c2pRate * c2pTotal;

  const csat = num(csAvgCsat);
  const csatThresholds = [num(settings.csat_band1_min), num(settings.csat_band2_min), num(settings.csat_band3_min)];
  const csatFactors = [
    num(settings.csat_factor_band1),
    num(settings.csat_factor_band2),
    num(settings.csat_factor_band3),
    num(settings.csat_factor_band4)
  ];
  const csatIndex = pickAtLeast(csat, csatThresholds);
  const csatFactor = csatFactors[csatIndex];

  // C2P is a direct payout to the agent who completed the conversion. It is
  // never reduced by the CSAT factor and is not split across the roster.
  const confirmationPool = confirmationGenerated * csatFactor / 100;
  const totalPool = confirmationPool + c2pGenerated;
  const rows = roster(csCodAgents).map(agent => {
    const agentC2pCount = num(c2pAgentCounts[agent.agent_user_id]);
    const confirmationShare = csCodAgents.length ? confirmationPool / csCodAgents.length : 0;
    const c2pShare = c2pRate * agentC2pCount;
    return {
      ...agent,
      c2pCount: agentC2pCount,
      confirmationShare,
      c2pShare,
      share: confirmationShare + c2pShare
    };
  });
  return {
    metric: { codRtoPct: rto, csAvgCsat: csat },
    rate,
    rateIndex,
    codRateBands: bandsWithMax(rateThresholds, rates),
    totalCodConfirmed: confirmedCount,
    c2pCount: c2pTotal,
    c2pRate,
    csatFactor,
    csatIndex,
    csatBands: bandsWithMin(csatThresholds, csatFactors),
    confirmationGenerated,
    c2pGenerated,
    confirmationPool,
    moneyGenerated: confirmationGenerated + c2pGenerated,
    totalPool,
    agentCount: rows.length,
    perAgent: rows.length ? confirmationPool / rows.length : null,
    agents: rows
  };
}

function unionAgents(teams, codes) {
  const seen = new Set();
  const result = [];
  for (const code of codes) {
    const team = (teams || []).find(item => item.team_code === code);
    for (const agent of (team?.agents || [])) {
      const id = String(agent.agent_user_id || "");
      if (!id || seen.has(id)) continue;
      seen.add(id);
      result.push(agent);
    }
  }
  return result;
}

function computeIncentiveMonth({ settings, codReport = {}, ofdNdrRtoReport = {}, teamDashboard = {}, abcAgentNetValues = {}, codAgentC2pCounts = {}, founderOrders = {} }) {
  const codSummary = codReport.summary || codReport;
  const ofdSummary = ofdNdrRtoReport.summary || ofdNdrRtoReport;
  const founderOverall = founderOrders.overall || {};
  const founderCod = founderOrders.cod || {};
  const founderOrderVolume = founderOrders.orderVolume || {};
  const teams = teamDashboard.teams || [];
  const abcAgents = unionAgents(teams, ["ABC"]).map(agent => ({
    ...agent,
    netValue: abcAgentNetValues[agent.agent_user_id] ?? 0
  }));
  const opsNdrAgents = unionAgents(teams, ["DISPATCH_OPS", "OFD_NDR_RTO"]);
    const csCodAgents = unionAgents(teams, ["CS", "COD"]);
  const csTeam = teams.find(team => team.team_code === "CS");
  const codRtoPct = founderCod.rtoPercent ?? 0;
  const totalCodConfirmed = codSummary.totalCodConfirmed ?? 0;
  const c2pCount = csCodAgents.reduce((sum, agent) => sum + num(codAgentC2pCounts[agent.agent_user_id]), 0);
  return {
    abc: computeAbcIncentive(settings, abcAgents),
    opsNdr: computeOpsNdrIncentive(settings, {
      rtoOutcomePct: founderOverall.rtoPercent ?? 0,
      totalOrders: founderOrderVolume.totalOrders ?? 0,
      ofdOrders: ofdSummary.ofdOrders ?? 0,
      rtoOrders: founderOverall.rto ?? 0
    }, opsNdrAgents),
    csCod: computeCsCodIncentive(settings, {
      codRtoPct,
      totalCodConfirmed,
      c2pCount,
      c2pAgentCounts: codAgentC2pCounts,
      csAvgCsat: csTeam?.totals?.average_rating ?? 0
    }, csCodAgents)
  };
}

module.exports = { DEFAULT_INCENTIVE_SETTINGS, progressiveSlabAmount, computeAbcIncentive, computeOpsNdrIncentive, computeCsCodIncentive, computeIncentiveMonth, unionAgents };
