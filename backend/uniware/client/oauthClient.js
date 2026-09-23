const axios = require("axios");

let tokenCache = { accessToken: null, refreshToken: null, expiresAt: 0 };
let refreshPromise = null;

function baseUrl() { return String(process.env.UNIWARE_BASE_URL || "").trim().replace(/\/$/, ""); }
function assertConfig() {
  for (const key of ["UNIWARE_BASE_URL", "UNIWARE_USERNAME", "UNIWARE_PASSWORD"]) {
    if (!String(process.env[key] || "").trim()) throw new Error(`${key} missing`);
  }
}
function invalidateToken() { tokenCache = { accessToken: null, refreshToken: null, expiresAt: 0 }; }

async function getAccessToken() {
  assertConfig();
  if (tokenCache.accessToken && Date.now() < tokenCache.expiresAt - 60000) return tokenCache.accessToken;
  if (refreshPromise) return refreshPromise;
  refreshPromise = (async () => {
    const body = tokenCache.refreshToken
      ? { grant_type: "refresh_token", refresh_token: tokenCache.refreshToken, client_id: process.env.UNIWARE_CLIENT_ID || "my-trusted-client" }
      : { grant_type: "password", username: process.env.UNIWARE_USERNAME, password: process.env.UNIWARE_PASSWORD, client_id: process.env.UNIWARE_CLIENT_ID || "my-trusted-client" };
    let response;
    try {
      response = await axios.get(`${baseUrl()}/oauth/token`, {
        params: body,
        headers: { "Content-Type": "application/json" }, timeout: 30000,
      });
    } catch (error) {
      error.uniwareStage = "OAuth GET /oauth/token";
      throw error;
    }
    const data = response.data || {};
    if (!data.access_token) throw new Error("Uniware OAuth response did not include access_token");
    tokenCache = {
      accessToken: data.access_token,
      refreshToken: data.refresh_token || tokenCache.refreshToken,
      expiresAt: Date.now() + Number(data.expires_in || 3600) * 1000,
    };
    return tokenCache.accessToken;
  })();
  try { return await refreshPromise; } finally { refreshPromise = null; }
}

module.exports = { getAccessToken, invalidateToken, __resetTokenCache: invalidateToken };
