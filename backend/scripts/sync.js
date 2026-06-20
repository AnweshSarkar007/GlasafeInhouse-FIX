const fs = require("fs");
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

    if (error) throw error;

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

    if (error) throw error;
    addRowsToMap(data);
  }

  for (let i = 0; i < referenceNos.length; i += chunkSize) {
    const chunk = referenceNos.slice(i, i + chunkSize);

    const { data, error } = await supabase
      .from("delhivery")
      .select("waybill, reference_no, attempt_count, current_status, final_status")
      .in("reference_no", chunk);

    if (error) throw error;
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

async function syncAbcLeads() {
  if (!exists(files.abcLeads)) {
    console.log("ABC leads.csv missing. Skipping...");
    return;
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
    return;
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

async function main() {
  try {
    console.log("Starting sync...");
    let shouldUpdateMasterOrders = true;
    let changedOrderIds = [];

    if (uploadType && uploadedFilePath) {
      if (uploadType === "ABC") {
        files.abcLeads = uploadedFilePath;
        await syncAbcLeads();
        shouldUpdateMasterOrders = false;
      }

      if (uploadType === "DELHIVERY_SHIPMENT") {
        files.delhiveryShipment = uploadedFilePath;
        changedOrderIds = await syncDelhiveryShipment();
      }

      else if (uploadType === "SHIPROCKET_SHIPMENT") {
        files.shiprocketShipment = uploadedFilePath;
        changedOrderIds = await syncShiprocketShipment();
      }

      else if (uploadType !== "ABC") {
        throw new Error(`Unknown upload type: ${uploadType}`);
      }

    } else {

      await syncDelhiveryShipment();
      await syncShiprocketShipment();

    }

    if (shouldUpdateMasterOrders) {
      if (["DELHIVERY_SHIPMENT", "SHIPROCKET_SHIPMENT"].includes(uploadType) && Array.isArray(changedOrderIds) && changedOrderIds.length) {
        await updateMasterOrders(changedOrderIds);
      } else {
        await updateMasterOrders();
      }
    }

    if (Array.isArray(changedOrderIds) && changedOrderIds.length) {
      console.log(`CHANGED_ORDER_IDS_JSON:${JSON.stringify(changedOrderIds)}`);
    }

    console.log("Sync completed.");

  } catch (err) {
    console.error("Sync failed:", err.message || err);
    process.exit(1);
  }
}

main();
