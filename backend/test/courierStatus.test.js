const test = require("node:test");
const assert = require("node:assert/strict");

const {
  getDelhiveryFinalStatus,
  getShadowfaxFinalStatus,
  getShiprocketFinalStatus,
  getUnmappedShadowfaxStatus,
  isDelhiveryTerminalStatus,
  normalizeStatus
} = require("../services/courierStatus");

test("normalizeStatus trims and uppercases status text", () => {
  assert.equal(normalizeStatus("  rto delivered "), "RTO DELIVERED");
});

test("delhivery mapping preserves RTO states", () => {
  assert.equal(getDelhiveryFinalStatus("RETURNED_TO_ORIGIN"), "RTO");
  assert.equal(getDelhiveryFinalStatus("RETURNING_TO_ORIGIN"), "RTO In Transit");
  assert.equal(getDelhiveryFinalStatus("LOST"), "RTO");
  assert.equal(isDelhiveryTerminalStatus("DELIVERED"), true);
});

test("shiprocket mapping treats return states as RTO", () => {
  assert.equal(getShiprocketFinalStatus("RETURN DELIVERED"), "RTO");
  assert.equal(getShiprocketFinalStatus("RTO DELIVERED"), "RTO");
  assert.equal(getShiprocketFinalStatus("RTO ACKNOWLEDGED"), "RTO In Transit");
  assert.equal(getShiprocketFinalStatus("RETURN PENDING"), "RTO In Transit");
  assert.equal(getShiprocketFinalStatus("RTO NDR"), "RTO In Transit");
});

test("Shadowfax sample statuses map into shared delivery states", () => {
  assert.equal(getShadowfaxFinalStatus({ status: "New" }), "READY_FOR_PICKUP");
  assert.equal(getShadowfaxFinalStatus({ status: "In Manifest" }), "IN TRANSIT");
  assert.equal(getShadowfaxFinalStatus({ status: "Received at Hub" }), "IN TRANSIT");
  assert.equal(getShadowfaxFinalStatus({ status: "Delivered" }), "DELIVERED");
  assert.equal(getShadowfaxFinalStatus({ status: "unknown", rtoDate: "2026-11-04T00:00:00Z" }), "RTO");
  assert.equal(getUnmappedShadowfaxStatus({ status: "Unfamiliar Status", orderStatus: "In Transit" }), false);
  assert.equal(getUnmappedShadowfaxStatus({ status: "Unfamiliar Status", deliveryDate: "2026-11-04T00:00:00Z" }), true);
  assert.equal(getUnmappedShadowfaxStatus({ status: "In Manifest", orderStatus: "In Transit" }), false);
});

test("Shadowfax uses specific statuses before generic categories and resolves current unmapped values", () => {
  const cases = [
    [{ status: "OFD", orderStatus: "Out for Delivery", subcategory: "Out for Delivery", category: "At Destination Hub" }, "OUT_FOR_DELIVERY"],
    [{ status: "Customer Not Contactable", orderStatus: "Customer Not Contactable", noOfAttempts: 1 }, "NDR 1"],
    [{ status: "Not Attempted", orderStatus: "Delivery Not Attempted", noOfAttempts: 2 }, "NDR 2"],
    [{ status: "Not Attempted", orderStatus: "Delivery Not Attempted", noOfAttempts: 0 }, "IN TRANSIT"],
    [{ status: "CID", orderStatus: "Customer Initiated Delay", noOfAttempts: 1 }, "NDR 1"],
    [{ status: "In RTO/RTS Process", orderStatus: "In Transit Return", subcategory: "Return - In transit", category: "Orders in Return Journey" }, "RTO In Transit"],
    [{ status: "RTS Delivered", orderStatus: "Returned to Seller" }, "RTO"],
    [{ status: "RTS", orderStatus: "Return Initiated" }, "RTO In Transit"],
    [{ status: "New", orderStatus: "Cancelled", subcategory: "To Be RTO Soon", category: "Need Attention" }, "RTO In Transit"],
    [{ status: "New", orderStatus: "Cancelled" }, "CANCELLED"],
    [{ status: "New", orderStatus: "Order Created", subcategory: "New", category: "Pending Pickup" }, "READY_FOR_PICKUP"],
    [{ status: "Assigned", orderStatus: "Assigned for Delivery" }, "OUT_FOR_DELIVERY"],
    [{ status: "Assigned", orderStatus: "At Hub", subcategory: "Yet to be attmepted", category: "At Destination Hub" }, "IN TRANSIT"],
    [{ status: "New", orderStatus: "Pickup On Hold", subcategory: "Attempted But Not Picked", category: "Pending Pickup" }, "READY_FOR_PICKUP"],
    [{ status: "New", orderStatus: "Seller Initiated Delay", subcategory: "Attempted But Not Picked", category: "Pending Pickup" }, "READY_FOR_PICKUP"],
    [{ status: "Pincode Updated", orderStatus: "Pincode Updated" }, "IN TRANSIT"]
  ];

  for (const [statusContext, expected] of cases) {
    assert.equal(getShadowfaxFinalStatus(statusContext), expected, JSON.stringify(statusContext));
    assert.equal(getUnmappedShadowfaxStatus(statusContext), false, JSON.stringify(statusContext));
  }

  assert.equal(getShadowfaxFinalStatus({ status: "unrecognized", orderStatus: "also unrecognized" }), "OTHER");
  assert.equal(getUnmappedShadowfaxStatus({ status: "unrecognized", orderStatus: "also unrecognized" }), true);
  assert.equal(
    getUnmappedShadowfaxStatus({ status: "In Manifest", orderStatus: "In Transit", category: "New Category" }),
    false,
    "an unfamiliar secondary field does not make a resolved combination unmapped"
  );
});
