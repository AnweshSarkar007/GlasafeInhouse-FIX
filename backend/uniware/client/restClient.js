const axios = require("axios");
const { getAccessToken, invalidateToken } = require("./oauthClient");

const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));

async function uniwareRequest(path, body = {}, opts = {}) {
  const maxRetries = Number(opts.maxRetries || 4);
  const url = `${String(process.env.UNIWARE_BASE_URL || "").trim().replace(/\/$/, "")}${path}`;
  let hasRetriedAuth = false;
  for (let attempt = 1; attempt <= maxRetries; attempt += 1) {
    let requestStage = "OAuth token request";
    try {
      const token = await getAccessToken();
      requestStage = `REST request ${path}`;
      const response = await axios.post(url, body, {
        timeout: Number(opts.timeout || 60000),
        headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
      });
      if (response.data?.successful === false) {
        const details = (response.data.errors || []).map(item => `${item.code || ""} ${item.message || item.description || ""}`.trim()).filter(Boolean).join("; ");
        throw new Error(`Uniware API rejected ${path}${details ? `: ${details}` : ""}`);
      }
      return response.data;
    } catch (error) {
      error.uniwareStage = error.uniwareStage || requestStage;
      const status = error.response?.status;
      if (status === 401 && !hasRetriedAuth) {
        hasRetriedAuth = true;
        invalidateToken();
        attempt -= 1;
        continue;
      }
      const retryable = [429, 500, 502, 503, 504].includes(status) || /timeout|ECONNRESET|ENOTFOUND|ETIMEDOUT|ECONNREFUSED/i.test(String(error.message || ""));
      if (retryable && attempt < maxRetries) {
        const retryAfter = Number(error.response?.headers?.["retry-after"]);
        await sleep(Number.isFinite(retryAfter) && retryAfter > 0 ? retryAfter * 1000 : attempt * 2000);
        continue;
      }
      throw error;
    }
  }
  throw new Error("Uniware request exhausted retries");
}

module.exports = { uniwareRequest };
