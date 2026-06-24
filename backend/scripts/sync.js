const fs = require("fs");
const crypto = require("crypto");
const path = require("path");
const csv = require("csv-parser");
const dotenv = require("dotenv");
const { createClient } = require("@supabase/supabase-js");

const { updateMasterOrders } = require("../services/updateMasterOrders");

dotenv.config({
  path: fs.existsSync(path.join(__dirname, "..", ".env"))
    ? path.join(__dirname, "..", ".env")
    : path.join(__dirname, "..", "..", ".env")
});

const supabase = createClient(
  process.env.SUPABASE_URL,
  process.env.SUPABASE_SERVICE_ROLE_KEY
);

const csvRoot = path.join(__dirname, "..", "csv");

const files = {
  delhiveryShipment: path.join(csvRoot, "delhivery", "shipment.csv"),
  shiprocketShipment: path.join(csvRoot, "shiprocket", "shipment.csv"),
  abcLeads: path.join(csvRoot, "abc", "leads.csv"),
  kwikengageAgentReport: path.join(csvRoot, "kwikengage", "agent-report.csv"),
  kwikengageCsatReport: path.join(csvRoot, "kwikengage", "csat-report.csv"),
  ozontelAgentCallSummary: path.join(csvRoot, "ozontel", "agent-call-summary.csv"),
  agentLoginDetails: path.join(csvRoot, "agent-login-details", "agent-login-details.csv"),
};
const uploadType = process.argv[2];
const uploadedFilePath = process.argv[3];

function exists(filePath) {
  return fs.existsSync(filePath);
}

function clean(value) {
  return value === undefined || value === null ? "" : String(value).trim();
}

function cleanOrderId(value) {
  return clean(value).replace("#", "").replace(/\s+/g, "");
}

function toNumber(value) {
  const cleaned = clean(value).replace(/,/g, "");
  if (!cleaned) return null;

  const num = Number(cleaned);
  return Number.isNaN(num) ? null : num;
}

function parseNumericValue(value) {
  const cleaned = clean(value).replace(/[%,$]/g, "").replace(/,/g, "");
  if (!cleaned || cleaned === "-" || /^n\/?a$/i.test(cleaned)) return null;
  const num = Number(cleaned);
  return Number.isNaN(num) ? null : num;
}

function normalizeDigits(value) {
  return clean(value).replace(/\D+/g, "");
}

function normalizeEmail(value) {
  return clean(value).toLowerCase();
}

function parseCsvDateTime(value) {
  const raw = clean(value);
  if (!raw) return null;

  const explicitTimezone = /([zZ]|[+-]\d{2}:?\d{2})$/.test(raw);
  if (explicitTimezone) {
    const direct = new Date(raw);
    if (!Number.isNaN(direct.getTime())) return direct.toISOString();
  }

  const toIstIso = (year, month, day, hour = 0, minute = 0, second = 0) => {
    const utcMillis = Date.UTC(year, month - 1, day, hour, minute, second) - (5.5 * 60 * 60 * 1000);
    const dt = new Date(utcMillis);
    return Number.isNaN(dt.getTime()) ? null : dt.toISOString();
  };

  const ymd = raw.match(/^(\d{4})-(\d{1,2})-(\d{1,2})(?:[ T](\d{1,2}):(\d{2})(?::(\d{2}))?\s*(AM|PM)?)?$/i);
  if (ymd) {
    const [, y, m, d, hh = "00", mm = "00", ss = "00", meridian = ""] = ymd;
    let hour = Number(hh);
    const ampm = String(meridian || "").toUpperCase();
    if (ampm === "PM" && hour < 12) hour += 12;
    if (ampm === "AM" && hour === 12) hour = 0;
    return toIstIso(Number(y), Number(m), Number(d), hour, Number(mm), Number(ss));
  }

  const slashDateTime = raw.match(/^(\d{1,2})[\/-](\d{1,2})[\/-](\d{4})(?:[ T](\d{1,2}):(\d{2})(?::(\d{2}))?\s*(AM|PM)?)?$/i);
  if (slashDateTime) {
    const [, firstPart, secondPart, y, hh = "00", mm = "00", ss = "00", meridian = ""] = slashDateTime;
    const first = Number(firstPart);
    const second = Number(secondPart);
    const dayFirst = first > 12 || second <= 12;
    const day = dayFirst ? first : second;
    const month = dayFirst ? second : first;
    const year = Number(y);
    let hour = Number(hh);
    const ampm = String(meridian || "").toUpperCase();
    if (ampm === "PM" && hour < 12) hour += 12;
    if (ampm === "AM" && hour === 12) hour = 0;
    return toIstIso(year, month, day, hour, Number(mm), Number(ss));
  }

  return null;
}

// Parse CSV date (no timezone shifts) — returns YYYY-MM-DD or null.
// Handles YYYY-MM-DD, DD-MM-YYYY, DD/MM/YYYY formats.
function parseCsvDate(value) {
  const raw = clean(value);
  if (!raw) return null;

  // YYYY-MM-DD format (ISO, no parsing needed)
  const iso = raw.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/);
  if (iso) {
    const [, y, m, d] = iso;
    const year = Number(y);
    const month = Number(m);
    const day = Number(d);
    if (month >= 1 && month <= 12 && day >= 1 && day <= 31) {
      return `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
    }
    return null;
  }

  // Slash/dash format: DD-MM-YYYY or DD/MM/YYYY or MM-DD-YYYY or MM/DD/YYYY
  // Use the same heuristic as parseCsvDateTime: if first part > 12, it's day-first.
  const slash = raw.match(/^(\d{1,2})[\/-](\d{1,2})[\/-](\d{4})$/);
  if (slash) {
    const [, firstPart, secondPart, y] = slash;
    const first = Number(firstPart);
    const second = Number(secondPart);
    const dayFirst = first > 12 || second <= 12;
    const day = dayFirst ? first : second;
    const month = dayFirst ? second : first;
    const year = Number(y);
    if (month >= 1 && month <= 12 && day >= 1 && day <= 31) {
      return `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
    }
    return null;
  }

  return null;
}

function normalizeAbcLeadKey(row) {
  return [
    clean(row["Created At"]),
    normalizeDigits(row["Phone Number"]),
    normalizeEmail(row["Email ID"]),
    clean(row["Drop Stage"]).toUpperCase(),
    String(toNumber(row["MRP Total"]) ?? "").trim()
  ].join("|");
}

function normalizeStatus(status) {
  return clean(status).toUpperCase();
}

function isTerminalStatus(currentStatus) {
  const status = normalizeStatus(currentStatus);

  return [
    "DELIVERED",
    "LOST",
    "RETURNING_TO_ORIGIN",
    "RETURNED_TO_ORIGIN",
    "CANCELLED",
  ].includes(status);
}

function getShipmentFinalStatus(currentStatus) {
  const status = normalizeStatus(currentStatus);

  if (["LOST", "RETURNED_TO_ORIGIN"].includes(status)) return "RTO";
  if (status === "RETURNING_TO_ORIGIN") return "RTO In Transit";
  if (status === "CANCELLED") return "CANCELLED";
  if (status === "DELIVERED") return "DELIVERED";
  if (status === "OUT_FOR_DELIVERY") return "OUT FOR DELIVERY";
  if (status === "READY_FOR_PICKUP") return "READY_FOR_PICKUP";
  if (status === "READY_TO_SHIP") return "READY_TO_SHIP";
  if (status === "SHIPPED") return "In Transit";

  return clean(currentStatus);
}

function getShipmentAttemptCount(row) {
  const raw =
    row["Attempt count"] ??
    row["Attempt Count"] ??
    row["attempt_count"] ??
    row["attempt count"];
  return Number(clean(raw) || 0);
}

function getShipmentDispatchCount(row) {
  const raw =
    row["Dispatch count"] ??
    row["Dispatch Count"] ??
    row["dispatch_count"] ??
    row["dispatch count"];
  return Number(clean(raw) || 0);
}

function getShiprocketFinalStatus(status) {
  status = normalizeStatus(status);

  const ndrMatch = status.match(/^UNDELIVERED-(\d+)(?:ST|ND|RD|TH)? ATTEMPT$/);

  if (ndrMatch) return `NDR - ${ndrMatch[1]}`;

  if (["DELIVERED", "RETURN DELIVERED"].includes(status)) return "DELIVERED";

  if (
    [
      "RTO DELIVERED",
      "RTO_DELIVERED",
      "DAMAGED"
    ].includes(status)
  ) {
    return "RTO";
  }

  if (
    [
      "RTO INITIATED",
      "RTO IN TRANSIT",
      "RTO OFD",
      "RTO_ACKNOWLEDGED",
    ].includes(status)
  ) {
    return "RTO In Transit";
  }

  if (["CANCELED", "CANCELLED", "RETURN CANCELLED"].includes(status)) {
    return "CANCELLED";
  }

  if (status === "OUT FOR DELIVERY") return "OUT_FOR_DELIVERY";

  if (
    [
      "SHIPPED",
      "IN TRANSIT",
      "IN TRANSIT-AT DESTINATION HUB",
      "REACHED DESTINATION HUB",
    ].includes(status)
  ) {
    return "IN TRANSIT";
  }

  if (["NEW ORDER", "INVOICED", "PICKUP SCHEDULED"].includes(status)) {
    return "READY_FOR_PICKUP";
  }

  if (["PICKUP ERROR", "PICKUP EXCEPTION"].includes(status)) return status;
  if (status === "UNTRACEABLE") return "NDR";

  return clean(status);
}

function parseCSV(filePath) {
  return new Promise((resolve, reject) => {
    const rows = [];

    fs.createReadStream(filePath)
      .pipe(csv())
      .on("data", row => rows.push(row))
      .on("end", () => resolve(rows))
      .on("error", reject);
  });
}

function normalizeHeader(value) {
  return clean(value).toLowerCase().replace(/[^a-z0-9]+/g, "");
}

function getRowValue(row, headerCandidates) {
  const entries = Object.entries(row || {});
  for (const candidate of headerCandidates) {
    const normalizedCandidate = normalizeHeader(candidate);
    const match = entries.find(([key]) => normalizeHeader(key) === normalizedCandidate);
    if (match) return match[1];
  }
  return "";
}

function hasRequiredHeaders(rows, requiredHeaders) {
  const firstRow = rows[0] || {};
  const normalizedKeys = new Set(Object.keys(firstRow).map(key => normalizeHeader(key)));
  return requiredHeaders.filter(header => !normalizedKeys.has(normalizeHeader(header)));
}

function parseBooleanValue(value) {
  const normalized = clean(value).toLowerCase();
  if (!normalized) return null;
  if (["true", "t", "yes", "y", "1"].includes(normalized)) return true;
  if (["false", "f", "no", "n", "0"].includes(normalized)) return false;
  return null;
}

function formatSupabaseError(error) {
  if (!error) return "Unknown Supabase error";
  const parts = [
    error.message,
    error.details,
    error.hint,
    error.code ? `code=${error.code}` : ""
  ].filter(Boolean);
  return parts.join(" | ");
}

function normalizeHashText(value) {
  return clean(value).toLowerCase().replace(/\s+/g, " ");
}

function buildRowHash(parts) {
  return crypto.createHash("sha256").update(parts.join("|")).digest("hex");
}

const ROW_HASH_LOOKUP_CHUNK_SIZE = 100;

async function upsertRowsInChunks(table, rows, onConflict, chunkSize = 250) {
  const totalChunks = Math.max(Math.ceil(rows.length / chunkSize), 1);
  for (let i = 0; i < rows.length; i += chunkSize) {
    const chunk = rows.slice(i, i + chunkSize);
    const chunkNumber = Math.floor(i / chunkSize) + 1;
    console.log(`Upserting ${table} batch ${chunkNumber}/${totalChunks} (${chunk.length} rows)...`);
    const { error } = await supabase
      .from(table)
      .upsert(chunk, { onConflict });

    if (error) throw error;
  }
}

async function insertRowsInChunks(table, rows, chunkSize = 250) {
  const totalChunks = Math.max(Math.ceil(rows.length / chunkSize), 1);
  for (let i = 0; i < rows.length; i += chunkSize) {
    const chunk = rows.slice(i, i + chunkSize);
    const chunkNumber = Math.floor(i / chunkSize) + 1;
    console.log(`Inserting ${table} batch ${chunkNumber}/${totalChunks} (${chunk.length} rows)...`);
    const { error } = await supabase
      .from(table)
      .insert(chunk);

    if (error) throw new Error(formatSupabaseError(error));
  }
}

async function insertRowsInChunksWithFallback(table, primaryRows, fallbackRows, chunkSize = 250) {
  try {
    await insertRowsInChunks(table, primaryRows, chunkSize);
  } catch (error) {
    const message = String(error?.message || error?.details || "");
    const isColumnMismatch = /column|schema cache|bad request/i.test(message);
    if (!isColumnMismatch || !fallbackRows) throw error;
    console.log(`Retrying ${table} insert with fallback column mapping...`);
    await insertRowsInChunks(table, fallbackRows, chunkSize);
  }
}

async function getExistingRowHashes(table, rowHashes) {
  if (!rowHashes.length) return new Set();

  const existing = new Set();
  const chunkSize = ROW_HASH_LOOKUP_CHUNK_SIZE;

  for (let i = 0; i < rowHashes.length; i += chunkSize) {
    const chunk = rowHashes.slice(i, i + chunkSize);
    const { data, error } = await supabase
      .from(table)
      .select("row_hash")
      .in("row_hash", chunk);

    if (error) throw new Error(formatSupabaseError(error));

    for (const row of data || []) {
      if (row.row_hash) existing.add(row.row_hash);
    }
  }

  return existing;
}

async function probeTableColumn(table, columnExpression) {
  const { error } = await supabase
    .from(table)
    .select(columnExpression)
    .limit(1);
  return !error;
}

async function getExistingRowsForDedup(table) {
  const { data, error } = await supabase
    .from(table)
    .select("*");

  if (error) throw new Error(formatSupabaseError(error));
  return Array.isArray(data) ? data : [];
}

async function syncAgentLoginDetails() {
  if (!exists(files.agentLoginDetails)) {
    console.log("Ozontel agent login details.csv missing. Skipping...");
    return 0;
  }

  console.log("Syncing Ozontel agent login details...");

  const rawRows = await parseCSV(files.agentLoginDetails);
  const requiredHeaders = ["Agent", "Mode", "Event", "Break", "StartDate", "EndDate"];
  const missingHeaders = hasRequiredHeaders(rawRows, requiredHeaders);
  if (missingHeaders.length) {
    throw new Error(`Ozontel agent login details CSV missing required headers: ${missingHeaders.join(", ")}`);
  }

  const validRows = rawRows.filter(row =>
    clean(getRowValue(row, ["Agent"])) &&
    clean(getRowValue(row, ["Mode"])) &&
    clean(getRowValue(row, ["Event"]))
  );

  if (!validRows.length) {
    console.log("No valid Ozontel agent login rows found.");
    console.log("Ozontel agent login details synced: 0 rows");
    return 0;
  }

  const hasRowHashColumn = await probeTableColumn("ozontel_agent_login_details", "row_hash");
  const hasBreakColumn = await probeTableColumn("ozontel_agent_login_details", "break");
  const hasBreakNameColumn = !hasBreakColumn && await probeTableColumn("ozontel_agent_login_details", "break_name");

  const mappedRows = validRows.map(row => {
    const agent = clean(getRowValue(row, ["Agent"]));
    const mode = clean(getRowValue(row, ["Mode"]));
    const event = clean(getRowValue(row, ["Event"]));
    const breakName = clean(getRowValue(row, ["Break"]));
    const startDate = parseCsvDateTime(getRowValue(row, ["StartDate", "Start Date"]));
    const endDate = parseCsvDateTime(getRowValue(row, ["EndDate", "End Date"]));

    return {
      row_hash: buildRowHash([
        normalizeHashText(agent),
        normalizeHashText(mode),
        normalizeHashText(event),
        normalizeHashText(breakName),
      startDate || "",
      endDate || ""
      ]),
      agent,
      mode,
      event,
      break: breakName,
      start_date: startDate,
      end_date: endDate,
      source_file: path.basename(files.agentLoginDetails),
      imported_at: new Date().toISOString()
    };
  }).filter(row => row.row_hash);

  const dedupedRows = Object.values(
    mappedRows.reduce((acc, row) => {
      acc[row.row_hash] = row;
      return acc;
    }, {})
  );

  let existingHashes;
  if (hasRowHashColumn) {
    existingHashes = await getExistingRowHashes(
      "ozontel_agent_login_details",
      dedupedRows.map(row => row.row_hash)
    );
  } else {
    const existingRows = await getExistingRowsForDedup("ozontel_agent_login_details");
    existingHashes = new Set(
      existingRows.map(row => buildRowHash([
        normalizeHashText(row.agent),
        normalizeHashText(row.mode),
        normalizeHashText(row.event),
        normalizeHashText(row.break ?? row.break_name ?? ""),
        row.start_date || row.startDate || "",
        row.end_date || row.endDate || ""
      ]))
    );
  }

  const newRows = dedupedRows.filter(row => !existingHashes.has(row.row_hash));

  console.log(`Ozontel agent login details parsed: ${validRows.length} rows`);
  console.log(`Ozontel agent login details deduped: ${dedupedRows.length} rows`);
  console.log(`Ozontel agent login details new rows: ${newRows.length} rows`);

  if (newRows.length) {
    const batchId = crypto.randomUUID();
    const baseRows = newRows.map(row => {
      const payload = {
        upload_batch_id: batchId,
        agent: row.agent,
        mode: row.mode,
        event: row.event,
        start_date: row.start_date,
        end_date: row.end_date,
        source_file: row.source_file,
        imported_at: row.imported_at
      };

      if (hasRowHashColumn) {
        payload.row_hash = row.row_hash;
      }

      if (hasBreakColumn) {
        payload.break = row.break;
      } else if (hasBreakNameColumn) {
        payload.break_name = row.break;
      } else {
        payload.break = row.break;
      }

      return payload;
    });

    const fallbackRows = baseRows.map(row => {
      const payload = { ...row };
      if (!hasRowHashColumn) {
        delete payload.row_hash;
      }
      if (hasBreakColumn) {
        delete payload.break_name;
      } else if (hasBreakNameColumn) {
        delete payload.break;
      }
      return payload;
    });

    await insertRowsInChunksWithFallback(
      "ozontel_agent_login_details",
      baseRows,
      fallbackRows,
      250
    );
  }

  console.log(`Ozontel agent login details synced: ${newRows.length} rows`);
  return newRows.length;
}

async function getExistingDelhiveryRows(waybills) {
  if (!waybills.length) return {};

  const existingMap = {};
  const chunkSize = 500;

  for (let i = 0; i < waybills.length; i += chunkSize) {
    const chunk = waybills.slice(i, i + chunkSize);

    const { data, error } = await supabase
      .from("delhivery")
      .select("waybill, attempt_count, current_status, final_status")
      .in("waybill", chunk);

    if (error) throw new Error(formatSupabaseError(error));

    for (const row of data || []) {
      existingMap[row.waybill] = row;
    }
  }

  return existingMap;
}

async function getExistingDelhiveryRowsForNdr(rows) {
  const existingMap = {};
  const chunkSize = 500;

  const addRowsToMap = data => {
    for (const row of data || []) {
      if (row.waybill) existingMap[row.waybill] = row;
      if (row.reference_no) existingMap[row.reference_no] = row;
    }
  };

  const waybills = [...new Set(rows.map(row => row.waybill).filter(Boolean))];
  const referenceNos = [...new Set(rows.map(row => row.referenceNo).filter(Boolean))];

  for (let i = 0; i < waybills.length; i += chunkSize) {
    const chunk = waybills.slice(i, i + chunkSize);

    const { data, error } = await supabase
      .from("delhivery")
      .select("waybill, reference_no, attempt_count, current_status, final_status")
      .in("waybill", chunk);

    if (error) throw new Error(formatSupabaseError(error));
    addRowsToMap(data);
  }

  for (let i = 0; i < referenceNos.length; i += chunkSize) {
    const chunk = referenceNos.slice(i, i + chunkSize);

    const { data, error } = await supabase
      .from("delhivery")
      .select("waybill, reference_no, attempt_count, current_status, final_status")
      .in("reference_no", chunk);

    if (error) throw new Error(formatSupabaseError(error));
    addRowsToMap(data);
  }

  return existingMap;
}

function mapAbcLead(row) {
  const createdAtRaw = clean(row["Created At"]);
  return {
    lead_key: normalizeAbcLeadKey(row),
    lead_created_at_raw: createdAtRaw,
    lead_created_at: parseCsvDateTime(createdAtRaw),
    customer_name: clean(row["Customer Name"]),
    customer_address: clean(row["Customer Address"]),
    abandoned_cart_link: clean(row["Abandoned Cart Link"]),
    phone_number: clean(row["Phone Number"]),
    phone_normalized: normalizeDigits(row["Phone Number"]),
    email_id: clean(row["Email ID"]),
    email_normalized: normalizeEmail(row["Email ID"]),
    drop_stage: clean(row["Drop Stage"]),
    mrp_total: toNumber(row["MRP Total"]),
    source_file: path.basename(files.abcLeads),
    imported_at: new Date().toISOString(),
    updated_at: new Date().toISOString()
  };
}

function mapKwikengageAgentReport(row) {
  const ticketId = clean(getRowValue(row, ["Ticket ID"]));
  return {
    ticket_id: ticketId,
    agent_name: clean(getRowValue(row, ["Agent Name"])),
    first_assigned_at: parseCsvDateTime(getRowValue(row, ["First Assigned At"])),
    first_agent_message_time: parseCsvDateTime(getRowValue(row, ["First Agent Message Time"])),
    last_agent_message_time: parseCsvDateTime(getRowValue(row, ["Last Agent Message Time"])),
    first_customer_message_time: parseCsvDateTime(getRowValue(row, ["First Customer Message Time"])),
    last_customer_message_time: parseCsvDateTime(getRowValue(row, ["Last Customer Message Time"])),
    last_resolution_time: parseCsvDateTime(getRowValue(row, ["Last Resolution Time"])),
    frt_seconds: toNumber(getRowValue(row, ["FRT (s)", "FRT", "FRT Seconds"])),
    agent_turns: toNumber(getRowValue(row, ["Agent Turns"])),
    customer_turns: toNumber(getRowValue(row, ["Customer Turns"])),
    escalated: parseBooleanValue(getRowValue(row, ["Esclated", "Escalated"])),
    resolved: parseBooleanValue(getRowValue(row, ["Resolved"])),
    closed: parseBooleanValue(getRowValue(row, ["Closed"])),
    transferred: parseBooleanValue(getRowValue(row, ["Transferred"])),
    resolution_time_seconds: toNumber(getRowValue(row, ["Resolution Time (s)", "Resolution Time", "Resolution Time Seconds"])),
    ticket_created_at: parseCsvDateTime(getRowValue(row, ["Created At"])),
    ticket_updated_at: parseCsvDateTime(getRowValue(row, ["Updated At"])),
    agent_report_source_file: path.basename(files.kwikengageAgentReport),
    agent_report_imported_at: new Date().toISOString(),
    row_updated_at: new Date().toISOString()
  };
}

function mapKwikengageCsatReport(row) {
  const ticketId = clean(getRowValue(row, ["Ticket ID"]));
  return {
    ticket_id: ticketId,
    rating: toNumber(getRowValue(row, ["Rating"])),
    csat_report_source_file: path.basename(files.kwikengageCsatReport),
    csat_report_imported_at: new Date().toISOString(),
    row_updated_at: new Date().toISOString()
  };
}

function mapOzontelAgentCallSummary(row) {
  const agentName = clean(getRowValue(row, ["Agent Name"]));
  const agentId = clean(getRowValue(row, ["Agent Id"]));
  const callType = clean(getRowValue(row, ["Call Type"]));
  const reportDate = parseCsvDate(getRowValue(row, ["Date"]));
  if (!reportDate) {
    return { row_hash: null };
  }
  const mapped = {
    agent_name: agentName,
    agent_id: agentId,
    call_type: callType,
    report_date: reportDate,
    total_calls: parseNumericValue(getRowValue(row, ["Total Calls"])),
    answered_calls: parseNumericValue(getRowValue(row, ["Answered Calls"])),
    answered_calls_pct: parseNumericValue(getRowValue(row, ["Answered Calls %", "Answered Calls Percent", "Answered Calls Percentage"])),
    abandoned_calls: parseNumericValue(getRowValue(row, ["Abandoned Calls"])),
    abandoned_calls_pct: parseNumericValue(getRowValue(row, ["Abandoned Calls %", "Abandoned Calls Percent", "Abandoned Calls Percentage"])),
    total_talk_time: clean(getRowValue(row, ["Total Talk Time"]))
  };

  const rowHash = buildRowHash([
    normalizeHashText(mapped.agent_id),
    normalizeHashText(mapped.agent_name),
    normalizeHashText(mapped.call_type),
    normalizeHashText(mapped.report_date || ""),
    String(mapped.total_calls ?? ""),
    String(mapped.answered_calls ?? ""),
    String(mapped.answered_calls_pct ?? ""),
    String(mapped.abandoned_calls ?? ""),
    String(mapped.abandoned_calls_pct ?? ""),
    normalizeHashText(mapped.total_talk_time)
  ]);

  return {
    row_hash: rowHash,
    ...mapped,
    source_file: path.basename(files.ozontelAgentCallSummary),
    imported_at: new Date().toISOString()
  };
}

async function syncKwikengageAgentReport() {
  if (!exists(files.kwikengageAgentReport)) {
    console.log("Kwikengage agent-report.csv missing. Skipping...");
    return 0;
  }

  console.log("Syncing Kwikengage agent report...");

  const rawRows = await parseCSV(files.kwikengageAgentReport);
  const requiredHeaders = [
    "Ticket ID",
    "Agent Name",
    "First Assigned At",
    "First Agent Message Time",
    "Last Agent Message Time",
    "First Customer Message Time",
    "Last Customer Message Time",
    "Last Resolution Time",
    "FRT (s)",
    "Agent Turns",
    "Customer Turns",
    "Esclated",
    "Resolved",
    "Closed",
    "Transferred",
    "Resolution Time (s)",
    "Created At",
    "Updated At"
  ];
  const missingHeaders = hasRequiredHeaders(rawRows, requiredHeaders);
  if (missingHeaders.length) {
    throw new Error(`Kwikengage agent CSV missing required headers: ${missingHeaders.join(", ")}`);
  }

  const validRows = rawRows.filter(row => clean(getRowValue(row, ["Ticket ID"])));

  if (!validRows.length) {
    console.log("No valid Kwikengage agent rows found.");
    console.log("Kwikengage agent report synced: 0 rows");
    return 0;
  }

  const mappedRows = validRows.map(mapKwikengageAgentReport).filter(row => row.ticket_id);
  const dedupedRows = Object.values(
    mappedRows.reduce((acc, row) => {
      acc[row.ticket_id] = row;
      return acc;
    }, {})
  );

  console.log(`Kwikengage agent report parsed: ${validRows.length} rows`);
  console.log(`Kwikengage agent report deduped: ${dedupedRows.length} rows`);
  await upsertRowsInChunks("kwikengage", dedupedRows, "ticket_id", 250);

  console.log(`Kwikengage agent report synced: ${dedupedRows.length} rows`);
  return dedupedRows.length;
}

async function syncKwikengageCsatReport() {
  if (!exists(files.kwikengageCsatReport)) {
    console.log("Kwikengage csat-report.csv missing. Skipping...");
    return 0;
  }

  console.log("Syncing Kwikengage CSAT report...");

  const rawRows = await parseCSV(files.kwikengageCsatReport);
  const requiredHeaders = ["Ticket ID", "Rating"];
  const missingHeaders = hasRequiredHeaders(rawRows, requiredHeaders);
  if (missingHeaders.length) {
    throw new Error(`Kwikengage CSAT CSV missing required headers: ${missingHeaders.join(", ")}`);
  }

  const validRows = rawRows.filter(row => clean(getRowValue(row, ["Ticket ID"])));

  if (!validRows.length) {
    console.log("No valid Kwikengage CSAT rows found.");
    console.log("Kwikengage CSAT synced: 0 rows");
    return 0;
  }

  const mappedRows = validRows
    .map(mapKwikengageCsatReport)
    .filter(row => row.ticket_id);

  const dedupedRows = Object.values(
    mappedRows.reduce((acc, row) => {
      acc[row.ticket_id] = row;
      return acc;
    }, {})
  );

  console.log(`Kwikengage CSAT parsed: ${validRows.length} rows`);
  console.log(`Kwikengage CSAT deduped: ${dedupedRows.length} rows`);
  await upsertRowsInChunks("kwikengage", dedupedRows, "ticket_id", 250);

  console.log(`Kwikengage CSAT synced: ${dedupedRows.length} rows`);
  return dedupedRows.length;
}

async function syncOzontelAgentCallSummary() {
  if (!exists(files.ozontelAgentCallSummary)) {
    console.log("Ozontel agent-call-summary.csv missing. Skipping...");
    return 0;
  }

  console.log("Syncing Ozontel agent call summary...");

  const rawRows = await parseCSV(files.ozontelAgentCallSummary);
  const requiredHeaders = [
    "Date",
    "Agent Name",
    "Agent Id",
    "Call Type",
    "Total Calls",
    "Answered Calls",
    "Answered Calls %",
    "Abandoned Calls",
    "Abandoned Calls %",
    "Total Talk Time"
  ];
  const missingHeaders = hasRequiredHeaders(rawRows, requiredHeaders);
  if (missingHeaders.length) {
    throw new Error(`Ozontel CSV missing required headers: ${missingHeaders.join(", ")}`);
  }

  const validRows = rawRows.filter(row => clean(getRowValue(row, ["Agent Name"])) && clean(getRowValue(row, ["Call Type"])));
  const invalidDateRows = validRows.filter(row => !parseCsvDate(getRowValue(row, ["Date"])));
  if (invalidDateRows.length) {
    throw new Error("Ozontel CSV contains missing or invalid Date values. Fix the Date column and upload again.");
  }
  if (!validRows.length) {
    console.log("No valid Ozontel rows found.");
    console.log("Ozontel agent call summary synced: 0 rows");
    return 0;
  }

  const mappedRows = validRows.map(mapOzontelAgentCallSummary).filter(row => row.row_hash);
  const dedupedRows = Object.values(
    mappedRows.reduce((acc, row) => {
      acc[row.row_hash] = row;
      return acc;
    }, {})
  );

  const existingHashes = await getExistingRowHashes(
    "ozontel_agent_call_summary",
    dedupedRows.map(row => row.row_hash)
  );

  const newRows = dedupedRows.filter(row => !existingHashes.has(row.row_hash));

  console.log(`Ozontel agent call summary parsed: ${validRows.length} rows`);
  console.log(`Ozontel agent call summary deduped: ${dedupedRows.length} rows`);
  console.log(`Ozontel agent call summary new rows: ${newRows.length} rows`);

  if (newRows.length) {
    const batchId = crypto.randomUUID();
    await insertRowsInChunks(
      "ozontel_agent_call_summary",
      newRows.map(row => ({
        ...row,
        upload_batch_id: batchId
      })),
      250
    );
  }

  console.log(`Ozontel agent call summary synced: ${newRows.length} rows`);
  return newRows.length;
}

async function syncAbcLeads() {
  if (!exists(files.abcLeads)) {
    console.log("ABC leads.csv missing. Skipping...");
    return 0;
  }

  console.log("Syncing ABC leads...");

  const rawRows = await parseCSV(files.abcLeads);
  const requiredHeaders = [
    "Created At",
    "Customer Name",
    "Customer Address",
    "Abandoned Cart Link",
    "Phone Number",
    "Email ID",
    "Drop Stage",
    "MRP Total"
  ];

  const firstRow = rawRows[0] || {};
  const missingHeaders = requiredHeaders.filter(header =>
    !Object.keys(firstRow).some(key => clean(key).toLowerCase() === header.toLowerCase())
  );
  if (missingHeaders.length) {
    throw new Error(`ABC CSV missing required headers: ${missingHeaders.join(", ")}`);
  }

  const validRows = rawRows.filter(row => clean(row["Created At"]));

  if (!validRows.length) {
    console.log("No valid ABC lead rows found.");
    console.log("ABC leads synced: 0 rows");
    return 0;
  }

  const mappedRows = validRows
    .map(mapAbcLead)
    .filter(row => row.lead_key);

  const dedupedRows = Object.values(
    mappedRows.reduce((acc, row) => {
      acc[row.lead_key] = row;
      return acc;
    }, {})
  );

  console.log(`ABC leads parsed: ${validRows.length} rows`);
  console.log(`ABC leads deduped: ${dedupedRows.length} rows`);
  await upsertRowsInChunks("abc_leads", dedupedRows, "lead_key", 250);

  console.log(`ABC leads synced: ${dedupedRows.length} rows`);
  return dedupedRows.length;
}

function mapDelhiveryShipment(row, existingRow = {}) {
  const currentStatus = clean(row["Current Status"]);
  const shipmentFinalStatus = getShipmentFinalStatus(currentStatus);
  const deliveredDate = clean(row["Delivered Date"]);
  const attemptCount = getShipmentAttemptCount(row);
  const dispatchCount = getShipmentDispatchCount(row);

  let finalStatus = shipmentFinalStatus;

  if (!isTerminalStatus(currentStatus) && attemptCount > 0) {
    finalStatus = `NDR ${attemptCount}`;
  }

  return {
    waybill: clean(row["Waybill"]),
    reference_no: clean(row["Reference No."]),

    pickup_date: clean(row["Pick Up Date"]),
    promised_delivery_date: clean(row["Promised Delivery Date"]),
    estimated_delivery_date: clean(row["Estimated Delivery Date"]),
    delivered_date: deliveredDate,

    city: clean(row["city"]) || clean(row["City"]),
    destination_state: clean(row["Destination State"]),
    pin: clean(row["PIN"]),
    type: clean(row["Type"]),

    amount: toNumber(row["Amount"]),
    cod_amount: toNumber(row["COD Amount"]),

    status_type: clean(row["Status Type"]),
    current_status: currentStatus,
    first_bagging_date: clean(row["First Bagging Date"]),

    attempt_count: attemptCount,
    dispatch_count: dispatchCount,
    final_status: finalStatus,
    rto_delivered_date: finalStatus === "RTO" ? deliveredDate : null,

    source_file: path.basename(files.delhiveryShipment),
    synced_at: new Date().toISOString(),
  };
}

async function syncDelhiveryShipment() {
  if (!exists(files.delhiveryShipment)) {
    console.log("Delhivery shipment.csv missing. Skipping...");
    return [];
  }

  console.log("Syncing Delhivery shipment...");

  const rawRows = await parseCSV(files.delhiveryShipment);
  const validRows = rawRows.filter(row => clean(row["Waybill"]));

  if (!validRows.length) {
    console.log("No valid Delhivery shipment rows found.");
    return [];
  }

  const waybills = [...new Set(validRows.map(row => clean(row["Waybill"])))];
  const existingRows = await getExistingDelhiveryRows(waybills);

  const mappedRows = validRows.map(row => {
    const waybill = clean(row["Waybill"]);
    return mapDelhiveryShipment(row, existingRows[waybill]);
  });

  const dedupedRows = Object.values(
    mappedRows.reduce((acc, row) => {
      acc[row.waybill] = row;
      return acc;
    }, {})
  );

  const { error } = await supabase
    .from("delhivery")
    .upsert(dedupedRows, { onConflict: "waybill" });

  if (error) throw error;

  console.log(`Delhivery shipment synced: ${dedupedRows.length} rows`);
  return dedupedRows
    .map(row => row.reference_no)
    .filter(Boolean);
}

function mapShiprocketShipment(row) {
  const orderId = clean(row["Order ID"]);
  const status = clean(row["Status"]);

  return {
    order_id: orderId,
    order_id_clean: cleanOrderId(orderId),

    shiprocket_created_at: clean(row["Shiprocket Created At"]),
    status,
    final_status: getShiprocketFinalStatus(status),
    channel_created_at: clean(row["Channel Created At"]),

    address_city: clean(row["Address City"]),
    address_state: clean(row["Address State"]),
    address_pincode: clean(row["Address Pincode"]),

    payment_method: clean(row["Payment Method"]),
    order_total: toNumber(row["Order Total"]),

    awb_code: clean(row["AWB Code"]),
    awb_assigned_date: clean(row["AWB Assigned Date"]),
    order_picked_up_date: clean(row["Order Picked Up Date"]),
    order_delivered_date: clean(row["Order Delivered Date"]),
    rto_initiated_date: clean(row["RTO Initiated Date"]),
    rto_delivered_date: clean(row["RTO Delivered Date"]),

    source_file: path.basename(files.shiprocketShipment),
    synced_at: new Date().toISOString(),
  };
}

async function syncShiprocketShipment() {
  console.log("Checking Shiprocket:", files.shiprocketShipment);

  if (!fs.existsSync(path.dirname(files.shiprocketShipment))) {
    console.log("Shiprocket folder missing:", path.dirname(files.shiprocketShipment));
    return;
  }

  console.log(
    "Shiprocket folder files:",
    fs.readdirSync(path.dirname(files.shiprocketShipment))
  );

  if (!exists(files.shiprocketShipment)) {
    console.log("Shiprocket shipment.csv missing. Skipping...");
    return;
  }

  console.log("Syncing Shiprocket shipment...");

  const rawRows = await parseCSV(files.shiprocketShipment);

  const mappedRows = rawRows
    .map(mapShiprocketShipment)
    .filter(row => row.order_id_clean);

  if (!mappedRows.length) {
    console.log("No valid Shiprocket shipment rows found.");
    return;
  }

  const dedupedRows = Object.values(
    mappedRows.reduce((acc, row) => {
      acc[row.order_id_clean] = row;
      return acc;
    }, {})
  );

  const { error } = await supabase
    .from("shiprocket")
    .upsert(dedupedRows, { onConflict: "order_id_clean" });

  if (error) throw error;

  console.log(`Shiprocket shipment synced: ${dedupedRows.length} rows`);
  return dedupedRows
    .map(row => row.order_id_clean)
    .filter(Boolean);
}

function perfLog(scope, step, startedAt, extra = {}) {
  const duration_ms = Date.now() - startedAt;
  const parts = [`[perf] scope=${scope}`, `step=${step}`, `duration_ms=${duration_ms}`];
  for (const [k, v] of Object.entries(extra)) parts.push(`${k}=${v}`);
  console.log(parts.join(" "));
}

async function main() {
  const mainStart = Date.now();
  const scope = uploadType || "sync";
  try {
    console.log("Starting sync...");
    let shouldUpdateMasterOrders = true;
    let changedOrderIds = [];
    let standaloneSyncCount = null;

    if (uploadType && uploadedFilePath) {
      if (uploadType === "ABC") {
        files.abcLeads = uploadedFilePath;
        const s = Date.now(); standaloneSyncCount = await syncAbcLeads(); perfLog(scope, "syncAbcLeads", s, { success: true, syncCount: standaloneSyncCount });
        shouldUpdateMasterOrders = false;
      } else if (uploadType === "KWIKENGAGE_AGENT_REPORT") {
        files.kwikengageAgentReport = uploadedFilePath;
        const s = Date.now(); standaloneSyncCount = await syncKwikengageAgentReport(); perfLog(scope, "syncKwikengageAgentReport", s, { success: true, syncCount: standaloneSyncCount });
        shouldUpdateMasterOrders = false;
      } else if (uploadType === "KWIKENGAGE_CSAT_REPORT") {
        files.kwikengageCsatReport = uploadedFilePath;
        const s = Date.now(); standaloneSyncCount = await syncKwikengageCsatReport(); perfLog(scope, "syncKwikengageCsatReport", s, { success: true, syncCount: standaloneSyncCount });
        shouldUpdateMasterOrders = false;
      } else if (uploadType === "OZONTEL_AGENT_CALL_SUMMARY") {
        files.ozontelAgentCallSummary = uploadedFilePath;
        const s = Date.now(); standaloneSyncCount = await syncOzontelAgentCallSummary(); perfLog(scope, "syncOzontelAgentCallSummary", s, { success: true, syncCount: standaloneSyncCount });
        shouldUpdateMasterOrders = false;
      } else if (uploadType === "AGENT_LOGIN_DETAILS") {
        files.agentLoginDetails = uploadedFilePath;
        const s = Date.now(); standaloneSyncCount = await syncAgentLoginDetails(); perfLog(scope, "syncAgentLoginDetails", s, { success: true, syncCount: standaloneSyncCount });
        shouldUpdateMasterOrders = false;
      } else if (uploadType === "DELHIVERY_SHIPMENT") {
        files.delhiveryShipment = uploadedFilePath;
        const s = Date.now();
        changedOrderIds = await syncDelhiveryShipment();
        perfLog(scope, "syncDelhiveryShipment", s, { success: true, changedOrderCount: changedOrderIds.length });
      } else if (uploadType === "SHIPROCKET_SHIPMENT") {
        files.shiprocketShipment = uploadedFilePath;
        const s = Date.now();
        changedOrderIds = await syncShiprocketShipment();
        perfLog(scope, "syncShiprocketShipment", s, { success: true, changedOrderCount: changedOrderIds.length });
      } else {
        throw new Error(`Unknown upload type: ${uploadType}`);
      }
    } else {
      const s1 = Date.now();
      const delhiveryOrderIds = await syncDelhiveryShipment();
      perfLog(scope, "syncDelhiveryShipment", s1, { success: true, changedOrderCount: Array.isArray(delhiveryOrderIds) ? delhiveryOrderIds.length : 0 });

      const s2 = Date.now();
      const shiprocketOrderIds = await syncShiprocketShipment();
      perfLog(scope, "syncShiprocketShipment", s2, { success: true, changedOrderCount: Array.isArray(shiprocketOrderIds) ? shiprocketOrderIds.length : 0 });

      changedOrderIds = [...new Set([
        ...(Array.isArray(delhiveryOrderIds) ? delhiveryOrderIds : []),
        ...(Array.isArray(shiprocketOrderIds) ? shiprocketOrderIds : [])
      ].filter(Boolean))];
    }

    if (shouldUpdateMasterOrders) {
      const s = Date.now();
      if (["DELHIVERY_SHIPMENT", "SHIPROCKET_SHIPMENT"].includes(uploadType) || !uploadType) {
        await updateMasterOrders(changedOrderIds);
      } else {
        await updateMasterOrders();
      }
      perfLog(scope, "updateMasterOrders", s, { success: true });
    }

    if (Array.isArray(changedOrderIds) && changedOrderIds.length) {
      console.log(`CHANGED_ORDER_IDS_JSON:${JSON.stringify(changedOrderIds)}`);
    }

    if (standaloneSyncCount !== null) {
      console.log(`SYNC_COUNT_JSON:${standaloneSyncCount}`);
    }

    perfLog(scope, "total", mainStart, { success: true });
    console.log("Sync completed.");

  } catch (err) {
    perfLog(scope, "total", mainStart, { success: false, code: err.code || "" });
    console.error("Sync failed:", err.message || err);
    process.exit(1);
  }
}

main();
