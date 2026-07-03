function parseMoneyAmount(value) {
  const raw = value?.amount ?? value?.shopMoney?.amount ?? value;
  if (raw === null || raw === undefined || raw === "") return null;
  const parsed = Number(raw);
  return Number.isFinite(parsed) ? parsed : null;
}

module.exports = {
  parseMoneyAmount,
  __test__: {
    parseMoneyAmount,
  }
};
