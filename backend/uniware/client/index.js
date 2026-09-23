const { uniwareRequest } = require("./restClient");

async function searchSaleOrders(params = {}, pagination = {}) {
  const { page = 0, pageSize = 100 } = pagination || {};
  return uniwareRequest("/services/rest/v1/oms/saleOrder/search", {
    ...params,
    searchOptions: {
      ...(params.searchOptions || {}),
      displayStart: Number(page) * Number(pageSize),
      displayLength: Number(pageSize),
      getCount: true,
    },
  });
}
async function getSaleOrder(code) {
  return uniwareRequest("/services/rest/v1/oms/saleorder/get", { code, paymentDetailRequired: true });
}
function notImplemented(name) { throw new Error(`${name} not implemented`); }

module.exports = {
  searchSaleOrders,
  getSaleOrder,
  getShippingPackage: (...args) => notImplemented("getShippingPackage"),
  getInvoice: (...args) => notImplemented("getInvoice"),
  getReturn: (...args) => notImplemented("getReturn"),
};
