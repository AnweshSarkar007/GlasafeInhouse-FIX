const path = require("path");
require("dotenv").config({
  path: require("fs").existsSync(path.join(__dirname, "..", ".env"))
    ? path.join(__dirname, "..", ".env")
    : path.join(__dirname, "..", "..", ".env")
});

const { runCustomerSync } = require("../shopify/customers/customerSync");

module.exports = {
  ...require("../shopify/customers/customerSync")
};

if (require.main === module) {
  runCustomerSync().catch(error => {
    console.error("Failed:", error.response?.data || error.message || error);
    process.exit(1);
  });
}
