const test = require("node:test");
const assert = require("node:assert/strict");

const {
  buildShadowfaxStatusObservations,
  dedupeShadowfaxRows,
  mapShadowfaxShipment,
  parseShadowfaxDate
} = require("../services/shadowfaxImport");

test("parses report timestamps as India local time and rejects invalid dates", () => {
  assert.equal(parseShadowfaxDate("04-11-2026 11:05"), "2026-11-04T05:35:00.000Z");
  assert.equal(parseShadowfaxDate("31-02-2026 10:00"), null);
  assert.equal(parseShadowfaxDate(""), null);
});

test("maps the supplied Shadowfax daily report columns", () => {
  const row = mapShadowfaxShipment({
    Client: "Glasafe",
    "AWB Number": "SF42892494178",
    "Client Order ID": "96403",
    "Request Type": "Marketplace Delivery",
    "Customer Pincode": "201308",
    "Customer City": "Greater Noida",
    "Order Date": "04-11-2026 11:04",
    "Last Status Updated At": "04-11-2026 11:05",
    "No of Attempts": "0",
    Catgory: "Pending Pickup",
    Subcategory: "Out for Pickup",
    "Order Status": "Out for Pickup",
    "Payment Mode": "PREPAID",
    "COD Amount": "0",
    Status: "New",
    "Estimated Delivery Date": "08-11-2026",
    "Current location": ""
  }, { sourceFile: "daily.csv", syncedAt: "2026-11-04T06:00:00.000Z" });

  assert.equal(row.awb, "SF42892494178");
  assert.equal(row.client_order_id, "96403");
  assert.equal(row.status, "New");
  assert.equal(row.category, "Pending Pickup");
  assert.equal(row.final_status, "READY_FOR_PICKUP");
  assert.equal(row.status_is_mapped, true);
  assert.equal(row.order_date, "2026-11-04T05:34:00.000Z");
  assert.equal(row.estimated_delivery_date, "2026-11-07T18:30:00.000Z");

  const observedTypo = mapShadowfaxShipment({
    "AWB Number": "SF1", "Client Order ID": "2", Status: "Received at Hub",
    "Order Status": "At Hub", Subcategory: "Yet to be attmepted", Catgory: "At Destination Hub"
  });
  assert.equal(observedTypo.final_status, "IN TRANSIT");
  assert.equal(observedTypo.status_is_mapped, true);

  const newCategory = mapShadowfaxShipment({
    "AWB Number": "SF2", "Client Order ID": "3", Status: "In Manifest",
    "Order Status": "In Transit", Subcategory: "Picked And In-transit", Catgory: "New Category"
  });
  assert.equal(newCategory.status_is_mapped, true);

  const ndr = mapShadowfaxShipment({
    "AWB Number": "SF3", "Client Order ID": "4", Status: "Customer Not Contactable",
    "Order Status": "Customer Not Contactable", Subcategory: "Attempted But Not Delivered",
    Catgory: "At Destination Hub", "No of Attempts": "2"
  });
  assert.equal(ndr.no_of_attempts, 2);
  assert.equal(ndr.final_status, "NDR 2");
  assert.equal(ndr.status_is_mapped, true);
});

test("daily upserts retain separate AWBs and dedupe repeated AWBs by latest status time", () => {
  const rows = [
    { awb: "A1", client_order_id: "100", last_status_updated_at: "2026-11-04T05:00:00.000Z", version: 1 },
    { awb: "A1", client_order_id: "100", last_status_updated_at: "2026-11-04T06:00:00.000Z", version: 2 },
    { awb: "A2", client_order_id: "100", last_status_updated_at: "2026-11-04T06:00:00.000Z", version: 3 }
  ];
  assert.deepEqual(dedupeShadowfaxRows(rows).map(row => row.version), [2, 3]);
});

test("unknown Shadowfax status combinations are grouped for durable review", () => {
  const rows = [
    { status_is_mapped: false, status: "Awaiting Scan", order_status: "In Transit", subcategory: "Hub", client_order_id: "1", awb: "A1" },
    { status_is_mapped: false, status: "Awaiting Scan", order_status: "In Transit", subcategory: "Hub", client_order_id: "2", awb: "A2" },
    { status_is_mapped: true, status: "Delivered", order_status: "Delivered", subcategory: "All", client_order_id: "3", awb: "A3" }
  ];
  const observations = buildShadowfaxStatusObservations(rows);
  assert.equal(observations.length, 1);
  assert.equal(observations[0].observed_count, 2);
  assert.equal(observations[0].sample_client_order_id, "1");
  assert.equal(observations[0].sample_awb, "A1");
});
