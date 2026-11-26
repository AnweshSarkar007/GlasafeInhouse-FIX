const { test, expect } = require("@playwright/test");
const http = require("node:http");
const fs = require("node:fs");
const path = require("node:path");
const app = require("../../server");

let server;
let baseURL;

test.beforeAll(async () => {
  server = http.createServer(app);
  await new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", resolve);
  });
  baseURL = `http://127.0.0.1:${server.address().port}`;
});

test.afterAll(async () => {
  server.closeAllConnections?.();
  await new Promise((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
});

test("login page renders the expected form", async ({ page }) => {
  const response = await page.goto(`${baseURL}/login.html`);

  expect(response).not.toBeNull();
  expect(response.status()).toBe(200);
  await expect(page).toHaveTitle("Glasafe Login");
  await expect(page.locator("#loginForm")).toBeVisible();
  await expect(page.locator("#email")).toHaveAttribute("type", "email");
  await expect(page.locator("#password")).toHaveAttribute("type", "password");
  await expect(page.locator("#loginBtn")).toHaveText("Login");
});

test("unauthenticated users are redirected away from the influencer portal", async ({ page }) => {
  await page.goto(`${baseURL}/influencer-followup.html`);

  await expect(page).toHaveURL(/\/login\.html$/);
  await expect(page.locator("#loginForm")).toBeVisible();
});

test("case-variant protected page paths remain behind authentication", async ({ page }) => {
  await page.goto(`${baseURL}/INFLUENCER-FOLLOWUP.HTML`);

  await expect(page).toHaveURL(/\/login\.html$/);
  await expect(page.locator("#loginForm")).toBeVisible();
});

test("compiled Founder React assets are served from the protected build pipeline", async ({ request }) => {
  const asset = fs.readdirSync(path.join(__dirname, "../../dist/founder/assets")).find(name => name.endsWith(".js"));
  expect(asset).toBeTruthy();
  const response = await request.get(`${baseURL}/founder-ui/assets/${asset}`);
  expect(response.status()).toBe(200);
  expect(response.headers()["content-type"]).toMatch(/javascript/);
});
