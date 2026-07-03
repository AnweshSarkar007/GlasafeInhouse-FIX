const path = require("path");
require("dotenv").config({
  path: require("fs").existsSync(path.join(__dirname, "..", ".env"))
    ? path.join(__dirname, "..", ".env")
    : path.join(__dirname, "..", "..", ".env")
});

const { runCustomerSync } = require("../shopify/customersSync");

module.exports = {
  ...require("../shopify/customersSync")
};

if (require.main === module) {
  runCustomerSync().catch(error => {
    console.error("Failed:", error.response?.data || error.message || error);
    process.exit(1);
  });
}
