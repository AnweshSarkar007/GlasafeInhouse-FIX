const path = require("path");
require("dotenv").config({
  path: require("fs").existsSync(path.join(__dirname, "..", ".env"))
    ? path.join(__dirname, "..", ".env")
    : path.join(__dirname, "..", "..", ".env")
});

const { runOrderSync } = require("../shopify/orders/orderSync");

runOrderSync().catch(err => {
  console.error("Failed:", err.response?.data || err.message || err);
  process.exit(1);
});
