// Operations report computation engine (backend).
//
// Computes the operations dashboard JSON and the Daily NDR Work Report rows
// directly in Node from the database. This is the working/tested path; the
// report endpoints prefer the SQL RPCs (get_operations_report /
// get_daily_ndr_work_report) when present and fall back to this engine.
//
// All date logic is Asia/Kolkata. KPIs count DISTINCT order_id_clean. Reporting
// dates use order_journey_logs.event_date (NOT Shopify order date); the Daily
// NDR report uses order_logs.created_at (work-save date).

const IST_TZ = "Asia/Kolkata";

const TRANSITION_CODES = [
  "NDR_TO_DELIVERED", "NDR_TO_RTO",
  "OFD_TO_DELIVERED", "OFD_TO_NDR", "OFD_TO_RTO",
  "RTO_TO_MANUAL_DISPATCH", "RTO_TO_NEW_ORDER_CREATED"
];

const RECOVERY_CODES = ["RTO_TO_MANUAL_DISPATCH", "RTO_TO_NEW_ORDER_CREATED"];

const TRANSITION_LABELS = {
  NDR_TO_DELIVERED: "NDR → Delivered",
  NDR_TO_RTO: "NDR → RTO",
  OFD_TO_DELIVERED: "OFD → Delivered",
  OFD_TO_NDR: "OFD → NDR",
  OFD_TO_RTO: "OFD → RTO",
  RTO_TO_MANUAL_DISPATCH: "RTO → Manual Dispatch",
  RTO_TO_NEW_ORDER_CREATED: "RTO → New Order"
};

const TRANSITION_STAGES = {
  NDR_TO_DELIVERED: ["NDR", "Delivered"],
  NDR_TO_RTO: ["NDR", "RTO"],
  OFD_TO_DELIVERED: ["OFD", "Delivered"],
  OFD_TO_NDR: ["OFD", "NDR"],
  OFD_TO_RTO: ["OFD", "RTO"],
  RTO_TO_MANUAL_DISPATCH: ["RTO", "Manual Dispatch"],
  RTO_TO_NEW_ORDER_CREATED: ["RTO", "New Order"]
};

// (previous_event_type, event_type) => automatic transition code.
function deriveAutoCode(prev, curr) {
  if (prev === "NDR" && curr === "DELIVERED") return "NDR_TO_DELIVERED";
  if (prev === "NDR" && curr === "RTO") return "NDR_TO_RTO";
  if (prev === "OFD" && curr === "DELIVERED") return "OFD_TO_DELIVERED";
  if (prev === "OFD" && curr === "NDR") return "OFD_TO_NDR";
  if (prev === "OFD" && curr === "RTO") return "OFD_TO_RTO";
  return null;
}

function pct(numerator, denominator) {
  if (!denominator) return 0;
  return Math.round((numerator / denominator) * 10000) / 100;
}

// ---- Asia/Kolkata date helpers -------------------------------------------

function istDateKey(value) {
  if (!value) return "";
  const date = value instanceof Date ? value : parseDbTimestamp(value);
  if (!date || Number.isNaN(date.getTime())) return typeof value === "string" ? value.slice(0, 10) : "";
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: IST_TZ, year: "numeric", month: "2-digit", day: "2-digit"
  }).formatToParts(date);
  const get = t => parts.find(p => p.type === t)?.value || "";
  return `${get("year")}-${get("month")}-${get("day")}`;
}

function todayIst() {
  return istDateKey(new Date());
}

function shiftIstDate(dateKey, days) {
  // dateKey 'YYYY-MM-DD' -> shifted by days, returned as 'YYYY-MM-DD'.
  const [y, m, d] = dateKey.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  dt.setUTCDate(dt.getUTCDate() + days);
  return dt.toISOString().slice(0, 10);
}

function listDates(fromKey, toKey) {
  const out = [];
  let cur = fromKey;
  let guard = 0;
  while (cur <= toKey && guard < 400) { out.push(cur); cur = shiftIstDate(cur, 1); guard++; }
  return out;
}

// DB timestamps may be "timestamp without time zone" (no zone). Treat naive
// values as UTC so ordering is consistent; exact zone is irrelevant for <=.
function parseDbTimestamp(value) {
  if (!value) return null;
  let raw = String(value).trim();
  if (raw && /\d{2}:\d{2}/.test(raw) && !/[zZ]$/.test(raw) && !/[+-]\d{2}:?\d{2}$/.test(raw)) {
    raw = raw.replace(" ", "T") + "Z";
  }
  const d = new Date(raw);
  return Number.isNaN(d.getTime()) ? null : d;
}

function rowTimestamp(row) {
  return parseDbTimestamp(row.transition_at) || parseDbTimestamp(row.created_at) ||
    parseDbTimestamp(row.event_date ? row.event_date + "T00:00:00Z" : null);
}

// ---- Supabase pagination --------------------------------------------------

async function fetchAllChunked(supabase, table, selectStr, orderIds, extraFilter) {
  const results = [];
  const ids = [...orderIds];
  const CHUNK = 200;
  for (let i = 0; i < ids.length; i += CHUNK) {
    const slice = ids.slice(i, i + CHUNK);
    let from = 0;
    const PAGE = 1000;
    while (true) {
      let q = supabase.from(table).select(selectStr).in("order_id_clean", slice).range(from, from + PAGE - 1);
      if (extraFilter) q = extraFilter(q);
      const { data, error } = await q;
      if (error) throw error;
      results.push(...(data || []));
      if (!data || data.length < PAGE) break;
      from += PAGE;
    }
  }
  return results;
}

async function fetchInRange(supabase, table, selectStr, fromDate, toDate) {
  const results = [];
  let from = 0;
  const PAGE = 1000;
  while (true) {
    const { data, error } = await supabase.from(table).select(selectStr)
      .gte("event_date", fromDate).lte("event_date", toDate)
      .range(from, from + PAGE - 1);
    if (error) throw error;
    results.push(...(data || []));
    if (!data || data.length < PAGE) break;
    from += PAGE;
  }
  return results;
}

// ---- Employees ------------------------------------------------------------

async function loadEmployees(supabase) {
  const { data, error } = await supabase.from("employee_users")
    .select("id, employee_name, user_role, report_permission, is_active");
  if (error) throw error;
  const byId = new Map();
  const byName = new Map();
  (data || []).forEach(e => {
    byId.set(e.id, e);
    if (e.employee_name) byName.set(e.employee_name.trim().toLowerCase(), e);
  });
  return { list: data || [], byId, byName };
}

// ---- Core report ----------------------------------------------------------

async function computeOperationsReport(supabase, { fromDate, toDate, agentUserId, agentMode }) {
  const employees = await loadEmployees(supabase);

  // 1. Rows whose event_date falls in range -> defines the order universe.
  const inRange = await fetchInRange(
    supabase, "order_journey_logs",
    "id, order_id_clean, event_type, event_date, transition_at, created_at, transition_code, previous_event_type, source_action_id, awb, order_value",
    fromDate, toDate
  );

  const orderIds = new Set(inRange.map(r => r.order_id_clean).filter(Boolean));
  if (orderIds.size === 0) {
    return emptyReport(employees);
  }

  // 2. Full event history for those orders (to derive predecessors).
  const allEvents = await fetchAllChunked(
    supabase, "order_journey_logs",
    "id, order_id_clean, event_type, event_date, transition_at, created_at, transition_code, previous_event_type, source_action_id, awb, order_value",
    orderIds
  );

  // 3. Order logs for attribution.
  const logs = await fetchAllChunked(
    supabase, "order_logs",
    "id, order_id_clean, action_id, agent_name, agent_user_id, agent_role, created_at",
    orderIds
  ).catch(async () => {
    // agent_user_id / agent_role columns may not exist yet -> retry without them.
    return fetchAllChunked(supabase, "order_logs",
      "id, order_id_clean, action_id, agent_name, created_at", orderIds);
  });

  const logsByOrder = new Map();
  const logByAction = new Map();
  logs.forEach(l => {
    if (!logsByOrder.has(l.order_id_clean)) logsByOrder.set(l.order_id_clean, []);
    logsByOrder.get(l.order_id_clean).push(l);
    if (l.action_id && !logByAction.has(l.action_id)) logByAction.set(l.action_id, l);
  });
  logsByOrder.forEach(arr => arr.sort((a, b) => (rowTimestamp(a) - rowTimestamp(b))));

  // Suppressed transitions (defensive; deleted rows are usually already gone).
  const { data: deletedRows } = await supabase.from("deleted_journey_events")
    .select("order_id_clean, event_date, event_type, transition_code");
  const suppressed = new Set((deletedRows || []).map(d =>
    `${d.order_id_clean}|${String(d.event_date).slice(0, 10)}|${d.event_type}|${d.transition_code || ""}`));

  // Resolve attribution for a journey row.
  function attribute(row) {
    let log = null;
    if (row.source_action_id && logByAction.has(row.source_action_id)) {
      log = logByAction.get(row.source_action_id);
    } else {
      const arr = logsByOrder.get(row.order_id_clean) || [];
      const ts = rowTimestamp(row);
      for (let i = arr.length - 1; i >= 0; i--) {
        if (rowTimestamp(arr[i]) <= ts) { log = arr[i]; break; }
      }
    }
    if (!log) return { userId: null, name: null, role: null };
    const emp = log.agent_user_id ? employees.byId.get(log.agent_user_id)
      : (log.agent_name ? employees.byName.get(String(log.agent_name).trim().toLowerCase()) : null);
    return {
      userId: log.agent_user_id || emp?.id || null,
      name: log.agent_name || emp?.employee_name || null,
      role: log.agent_role || emp?.user_role || null
    };
  }

  function agentMatches(attr) {
    if (agentMode === "UNASSIGNED") return !attr.userId && !attr.name;
    if (agentMode === "AGENT" && agentUserId) return String(attr.userId) === String(agentUserId);
    return true; // ALL
  }

  // Build the transition list (manual stored codes + derived automatic).
  const eventsByOrder = new Map();
  allEvents.forEach(e => {
    if (!eventsByOrder.has(e.order_id_clean)) eventsByOrder.set(e.order_id_clean, []);
    eventsByOrder.get(e.order_id_clean).push(e);
  });

  const transitions = [];
  eventsByOrder.forEach(arr => {
    arr.sort((a, b) => (rowTimestamp(a) - rowTimestamp(b)) || (a.id - b.id));
    for (let i = 0; i < arr.length; i++) {
      const row = arr[i];
      const dateKey = String(row.event_date).slice(0, 10);
      if (dateKey < fromDate || dateKey > toDate) continue;
      let code = row.transition_code || null;
      let prevStage = row.previous_event_type;
      if (!code) {
        const prev = i > 0 ? arr[i - 1].event_type : null;
        code = deriveAutoCode(prev, row.event_type);
        prevStage = prev;
      }
      if (!code || !TRANSITION_CODES.includes(code)) continue;
      if (suppressed.has(`${row.order_id_clean}|${dateKey}|${row.event_type}|${code}`)) continue;
      const attr = attribute(row);
      transitions.push({
        orderId: row.order_id_clean, code, eventDate: dateKey, ts: rowTimestamp(row),
        attr, awb: row.awb, orderValue: row.order_value,
        prevStage: prevStage || TRANSITION_STAGES[code][0], currStage: TRANSITION_STAGES[code][1]
      });
    }
  });

  // Base NDR/OFD/RTO arrivals (transition_code null) within range, attributed.
  const baseEvents = inRange
    .filter(r => !r.transition_code && ["NDR", "OFD", "RTO"].includes(r.event_type))
    .map(r => ({ orderId: r.order_id_clean, type: r.event_type, attr: attribute(r),
                 dateKey: String(r.event_date).slice(0, 10) }));

  // ---- Aggregate with the agent filter applied consistently ----
  const filteredBase = baseEvents.filter(b => agentMatches(b.attr));
  const filteredTransitions = transitions.filter(t => agentMatches(t.attr));

  const distinctBy = (items, pred) => new Set(items.filter(pred).map(i => i.orderId)).size;
  const totalNdr = distinctBy(filteredBase, b => b.type === "NDR");
  const totalOfd = distinctBy(filteredBase, b => b.type === "OFD");
  const totalRto = distinctBy(filteredBase, b => b.type === "RTO");

  const codeOrders = code => new Set(filteredTransitions.filter(t => t.code === code).map(t => t.orderId));
  const transObj = {};
  for (const code of TRANSITION_CODES) {
    const orders = codeOrders(code).size;
    let denom = 0;
    if (code.startsWith("NDR_")) denom = totalNdr;
    else if (code.startsWith("OFD_")) denom = totalOfd;
    else denom = totalRto;
    transObj[code] = { orders, pct: pct(orders, denom) };
  }

  const recoveredOrders = new Set(
    filteredTransitions.filter(t => RECOVERY_CODES.includes(t.code)).map(t => t.orderId)
  );
  const rtoRecovery = { orders: recoveredOrders.size, pct: pct(recoveredOrders.size, totalRto) };

  // ---- Daily trend ----
  const dailyTrend = listDates(fromDate, toDate).map(d => {
    const dayT = filteredTransitions.filter(t => t.eventDate === d);
    const dset = code => new Set(dayT.filter(t => t.code === code).map(t => t.orderId)).size;
    const recovered = new Set(dayT.filter(t => RECOVERY_CODES.includes(t.code)).map(t => t.orderId)).size;
    return {
      date: d,
      ndrToDelivered: dset("NDR_TO_DELIVERED"),
      ndrToRto: dset("NDR_TO_RTO"),
      ofdToDelivered: dset("OFD_TO_DELIVERED"),
      ofdToNdr: dset("OFD_TO_NDR"),
      rtoRecovery: recovered
    };
  });

  // ---- Agent performance (grouped by attributed identity; agent filter NOT applied) ----
  const agentPerf = buildAgentPerformance(baseEvents, transitions, employees);

  // ---- Recent transitions (latest 50, agent filter applied) ----
  const orderDisplay = await loadOrderDisplay(supabase, orderIds);
  const recent = filteredTransitions
    .slice()
    .sort((a, b) => (b.ts - a.ts))
    .slice(0, 50)
    .map(t => ({
      date: t.eventDate,
      orderId: orderDisplay.get(t.orderId)?.order_id || ("#" + t.orderId),
      agent: t.attr.name || "Unassigned / System",
      previousStage: t.prevStage || "-",
      currentStage: t.currStage || "-",
      transition: TRANSITION_LABELS[t.code] || t.code,
      awb: t.awb || orderDisplay.get(t.orderId)?.awb || "",
      orderValue: t.orderValue != null ? t.orderValue : (orderDisplay.get(t.orderId)?.order_total ?? null)
    }));

  return {
    summary: {
      totalNdr, totalOfd, totalRto,
      rtoRecovery
    },
    transitions: transObj,
    dailyTrend,
    agentPerformance: agentPerf,
    recentTransitions: recent
  };
}

function buildAgentPerformance(baseEvents, transitions, employees) {
  const groups = new Map(); // key -> agg
  const keyOf = attr => {
    if (attr.userId) return "u:" + attr.userId;
    if (attr.name) return "n:" + attr.name.toLowerCase();
    return "UNASSIGNED";
  };
  const ensure = (key, attr) => {
    if (!groups.has(key)) {
      let name = "Unassigned / System", role = "-", inactive = false, agentId = "UNASSIGNED";
      if (key.startsWith("u:")) {
        const emp = employees.byId.get(attr.userId);
        name = emp?.employee_name || attr.name || "Unknown";
        role = emp?.user_role || attr.role || "-";
        inactive = emp ? emp.is_active === false : true;
        agentId = attr.userId;
      } else if (key.startsWith("n:")) {
        const emp = employees.byName.get(attr.name.toLowerCase());
        name = attr.name; role = emp?.user_role || attr.role || "-";
        inactive = emp ? emp.is_active === false : true;
        agentId = emp?.id || "UNASSIGNED";
      }
      groups.set(key, {
        agentId, agentName: name, role, inactive,
        ndrOrders: new Set(), ndrDelivered: new Set(), ndrRto: new Set(),
        ofdOrders: new Set(), ofdDelivered: new Set(), ofdNdr: new Set(), ofdRto: new Set(),
        rtoOrders: new Set(), rtoManual: new Set(), rtoNewOrder: new Set(), recovered: new Set()
      });
    }
    return groups.get(key);
  };

  baseEvents.forEach(b => {
    const g = ensure(keyOf(b.attr), b.attr);
    if (b.type === "NDR") g.ndrOrders.add(b.orderId);
    else if (b.type === "OFD") g.ofdOrders.add(b.orderId);
    else if (b.type === "RTO") g.rtoOrders.add(b.orderId);
  });
  transitions.forEach(t => {
    const g = ensure(keyOf(t.attr), t.attr);
    const map = {
      NDR_TO_DELIVERED: "ndrDelivered", NDR_TO_RTO: "ndrRto",
      OFD_TO_DELIVERED: "ofdDelivered", OFD_TO_NDR: "ofdNdr", OFD_TO_RTO: "ofdRto",
      RTO_TO_MANUAL_DISPATCH: "rtoManual", RTO_TO_NEW_ORDER_CREATED: "rtoNewOrder"
    };
    const f = map[t.code];
    if (f) g[f].add(t.orderId);
    if (RECOVERY_CODES.includes(t.code)) g.recovered.add(t.orderId);
  });

  return [...groups.values()].map(g => ({
    agentId: g.agentId, agentName: g.agentName, role: g.role, inactive: g.inactive,
    totalNdr: g.ndrOrders.size, ndrDelivered: g.ndrDelivered.size, ndrRto: g.ndrRto.size,
    totalOfd: g.ofdOrders.size, ofdDelivered: g.ofdDelivered.size, ofdNdr: g.ofdNdr.size, ofdRto: g.ofdRto.size,
    totalRto: g.rtoOrders.size, rtoManualDispatch: g.rtoManual.size, rtoNewOrder: g.rtoNewOrder.size,
    rtoRecovery: g.recovered.size, recoveryPct: pct(g.recovered.size, g.rtoOrders.size)
  })).sort((a, b) => (b.totalNdr + b.totalOfd + b.totalRto) - (a.totalNdr + a.totalOfd + a.totalRto));
}

async function loadOrderDisplay(supabase, orderIds) {
  const map = new Map();
  const ids = [...orderIds];
  const CHUNK = 300;
  for (let i = 0; i < ids.length; i += CHUNK) {
    const { data } = await supabase.from("master_orders")
      .select("order_id_clean, order_id, awb, order_total").in("order_id_clean", ids.slice(i, i + CHUNK));
    (data || []).forEach(r => map.set(r.order_id_clean, r));
  }
  return map;
}

function emptyReport(employees) {
  const transObj = {};
  for (const c of TRANSITION_CODES) transObj[c] = { orders: 0, pct: 0 };
  return {
    summary: { totalNdr: 0, totalOfd: 0, totalRto: 0, rtoRecovery: { orders: 0, pct: 0 } },
    transitions: transObj, dailyTrend: [], agentPerformance: [], recentTransitions: []
  };
}

// ---- Daily NDR Work Report ------------------------------------------------

const REMARK_FIELD = /(^|_)remarks$/i;
const NOTE_FIELD = /(^|_)notes$/i;

async function computeDailyNdrWork(supabase, { reportDate, agentUserId, agentMode }) {
  // Pull all log rows, then keep those whose IST work-save date matches.
  // (order_logs is small; for large installs the RPC variant is preferred.)
  let selectStr = "id, order_id_clean, action_id, field_name, new_value, agent_name, agent_user_id, agent_role, created_at, queue_type, status_at_action, awb_at_action, action_section";
  let rows;
  {
    const res = await supabase.from("order_logs").select(selectStr);
    if (res.error) {
      // Snapshot/attribution columns missing -> minimal legacy projection.
      selectStr = "id, order_id_clean, action_id, field_name, new_value, agent_name, created_at, action_section";
      const res2 = await supabase.from("order_logs").select(selectStr);
      if (res2.error) throw res2.error;
      rows = res2.data || [];
    } else {
      rows = res.data || [];
    }
  }

  // Keep NDR-queue rows saved on the selected IST date.
  const onDate = rows.filter(r => istDateKey(r.created_at) === reportDate);
  const ndrRows = onDate.filter(r => {
    const queue = r.queue_type || (["NDR", "OFD", "RTO", "SEARCH"].includes(r.action_section) ? r.action_section : null);
    if (queue) return queue === "NDR";
    // Legacy fallback: no queue info -> treat NDR-status snapshots as NDR.
    const status = String(r.status_at_action || "").toUpperCase();
    return status.startsWith("NDR");
  });

  // Agent filter (before combining).
  const filtered = ndrRows.filter(r => {
    if (agentMode === "UNASSIGNED") return !r.agent_user_id && !r.agent_name;
    if (agentMode === "AGENT" && agentUserId) return String(r.agent_user_id) === String(agentUserId);
    return true;
  });

  // Group by order, then by action_id (chronological), combine remarks/notes.
  const byOrder = new Map();
  filtered.forEach(r => {
    if (!byOrder.has(r.order_id_clean)) byOrder.set(r.order_id_clean, []);
    byOrder.get(r.order_id_clean).push(r);
  });

  const orderIds = [...byOrder.keys()];
  const display = await loadOrderDisplay(supabase, new Set(orderIds));

  const records = [];
  for (const [orderId, group] of byOrder) {
    group.sort((a, b) => (parseDbTimestamp(a.created_at) - parseDbTimestamp(b.created_at)) || (a.id - b.id));
    const remarks = [];
    const notes = [];
    let latestAwb = null, latestStatus = null;
    // Walk actions in order; collect distinct remark/note values.
    for (const r of group) {
      const val = String(r.new_value ?? "").trim();
      if (val) {
        if (REMARK_FIELD.test(r.field_name) && !remarks.includes(val)) remarks.push(val);
        else if (NOTE_FIELD.test(r.field_name) && !notes.includes(val)) notes.push(val);
      }
      if (r.awb_at_action) latestAwb = r.awb_at_action;
      if (r.status_at_action) latestStatus = r.status_at_action;
    }
    const disp = display.get(orderId);
    records.push({
      report_date: reportDate,
      order_id: disp?.order_id || ("#" + orderId),
      awb: latestAwb || disp?.awb || "",
      current_status: latestStatus || "NDR",
      remarks: remarks.join(" | "),
      notes: notes.join(" | ")
    });
  }

  records.sort((a, b) => String(a.order_id).localeCompare(String(b.order_id)));
  return records;
}

module.exports = {
  IST_TZ, TRANSITION_CODES, TRANSITION_LABELS,
  istDateKey, todayIst, shiftIstDate, listDates,
  computeOperationsReport, computeDailyNdrWork, loadEmployees
};
