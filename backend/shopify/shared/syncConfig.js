function isValidDateOnly(value) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value || "")) return false;
  const parsed = new Date(`${value}T00:00:00.000Z`);
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().startsWith(value);
}

function normalizeBackfillStart(value) {
  if (!value || !isValidDateOnly(value)) return null;
  return `${value}T00:00:00Z`;
}

function normalizeBackfillEnd(value) {
  if (!value || !isValidDateOnly(value)) return null;
  return `${value}T00:00:00Z`;
}

function addUtcDays(isoValue, days) {
  const date = new Date(isoValue);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().replace(/\.\d{3}Z$/, "Z");
}

function getBackfillRange(days) {
  const start = new Date();
  start.setTime(start.getTime() - (days * 24 * 60 * 60 * 1000));

  return {
    startDate: start.toISOString().replace(/\.\d{3}Z$/, "Z"),
    endDate: new Date().toISOString().replace(/\.\d{3}Z$/, "Z"),
  };
}

function buildDailySegments(startDate, endDate) {
  const segments = [];
  const overallEndExclusive = addUtcDays(endDate, 1);
  let cursor = startDate;

  while (cursor < overallEndExclusive) {
    const next = addUtcDays(cursor, 1);
    segments.push({
      startDate: cursor,
      endDate: next < overallEndExclusive ? next : overallEndExclusive,
    });
    cursor = next;
  }

  return segments;
}

function readArg(argv, prefix) {
  const match = (Array.isArray(argv) ? argv : []).find(arg => arg.startsWith(prefix));
  return match ? match.slice(prefix.length) : null;
}

function readOrderQueryField(argv, env) {
  const requested = readArg(argv, "--query-field=") || env.SHOPIFY_BACKFILL_QUERY_FIELD || "updated_at";
  if (!["updated_at", "created_at"].includes(requested)) {
    throw new Error("Shopify order backfill query field must be updated_at or created_at");
  }
  return requested;
}

function buildOrderBackfillConfig({ argv = [], env = process.env } = {}) {
  const validBackfillDays = new Set([1, 2, 5]);
  const mode = readArg(argv, "--mode=") || env.SHOPIFY_BACKFILL_MODE;
  const queryField = readOrderQueryField(argv, env);
  const startDate = normalizeBackfillStart(readArg(argv, "--start=") || env.SHOPIFY_BACKFILL_START);
  const endDate = normalizeBackfillEnd(readArg(argv, "--end=") || env.SHOPIFY_BACKFILL_END);

  if (mode === "custom" || (!mode && startDate)) {
    if (!startDate) {
      throw new Error("Custom Shopify backfill requires a valid start date in YYYY-MM-DD format");
    }
    if (!endDate) {
      throw new Error("Custom Shopify backfill requires a valid end date in YYYY-MM-DD format");
    }
    if (endDate < startDate) {
      throw new Error("Custom Shopify backfill end date must be on or after the start date");
    }
    return {
      mode: "custom",
      startDate,
      endDate,
      queryField,
      segments: buildDailySegments(startDate, endDate),
    };
  }

  const days = Number(readArg(argv, "--days=") || env.SHOPIFY_BACKFILL_DAYS || 1);
  const backfillDays = validBackfillDays.has(days) ? days : 1;

  return {
    mode: "days",
    backfillDays,
    queryField,
    ...getBackfillRange(backfillDays),
  };
}

function buildCustomerSyncConfig({ argv = [], env = process.env } = {}) {
  const validBackfillDays = new Set([1, 2, 5, 7, 30]);
  const mode = readArg(argv, "--mode=") || env.SHOPIFY_CUSTOMER_SYNC_MODE;

  if (mode === "all" || !mode) {
    return { mode: "all" };
  }

  if (mode === "custom") {
    const startDate = normalizeBackfillStart(readArg(argv, "--start=") || env.SHOPIFY_CUSTOMER_BACKFILL_START);
    const endDate = normalizeBackfillEnd(readArg(argv, "--end=") || env.SHOPIFY_CUSTOMER_BACKFILL_END);

    if (!startDate || !endDate || endDate < startDate) {
      throw new Error("Custom Shopify customer sync requires valid YYYY-MM-DD start/end dates");
    }

    return { mode: "custom", startDate, endDate };
  }

  const days = Number(readArg(argv, "--days=") || env.SHOPIFY_CUSTOMER_BACKFILL_DAYS || 1);
  const backfillDays = validBackfillDays.has(days) ? days : 1;

  return {
    mode: "days",
    backfillDays,
    ...getBackfillRange(backfillDays),
  };
}

module.exports = {
  addUtcDays,
  buildCustomerSyncConfig,
  buildDailySegments,
  buildOrderBackfillConfig,
  getBackfillRange,
  isValidDateOnly,
  normalizeBackfillEnd,
  normalizeBackfillStart,
  readOrderQueryField,
};
