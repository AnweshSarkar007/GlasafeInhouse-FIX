const { defineConfig } = require("@playwright/test");

module.exports = defineConfig({
  testDir: "./test/playwright",
  testMatch: "**/*.spec.js",
  timeout: 30_000,
  fullyParallel: true,
  reporter: "list",
  use: {
    browserName: "chromium",
    headless: true,
    trace: "retain-on-failure"
  }
});
