const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");
const { JSDOM } = require("jsdom");

const pagePath = require("node:path").join(__dirname, "../../frontend/users.html");

test("Users page keeps the employee management contract while using the redesigned layout", () => {
  const html = fs.readFileSync(pagePath, "utf8");
  const dom = new JSDOM(html);
  const { document } = dom.window;

  assert.ok(document.querySelector(".users-hero"));
  assert.equal(document.querySelector("#usersPageTitle").textContent, "User Management");
  assert.equal(document.querySelectorAll(".users-summary-card").length, 3);
  assert.equal(document.querySelector("#employeeRows").tagName, "TBODY");
  assert.ok(document.querySelector("#usersHorizontalControls"));
  assert.ok(document.querySelector("#employeePrevious"));
  assert.ok(document.querySelector("#employeeNext"));

  const requiredIds = [
    "employeeForm", "employeeId", "employeeName", "employeeEmail", "employeePassword", "confirmPassword",
    "designation", "userRole", "codReportTags", "abcReportTags", "codC2pTags", "csTags",
    "uploadAccess", "ndrOfdRtoAccess", "opsWorkspaceAccess", "codWorkspaceAccess", "abcWorkspaceAccess", "csWorkspaceAccess",
    "codReportAccess", "abcReportAccess", "opsReportAccess", "ofdNdrRtoReportAccess", "userManagementAccess",
    "remarkDeleteAccess", "teamPerformanceAccess", "founderDashboardAccess", "instagramCreatorViewAccess",
    "instagramCreatorEditAccess", "instagramCreatorDecisionAccess", "instagramCreatorApproachAccess",
    "instagramCreatorNegotiationAccess", "instagramCreatorExecutionAccess", "instagramCreatorPaymentAccess", "isActive",
    "formError", "passwordDialog", "passwordForm", "passwordEmployeeId", "newPassword", "confirmNewPassword", "passwordError"
  ];
  for (const id of requiredIds) assert.ok(document.getElementById(id), `missing Users page control: ${id}`);

  const inlineScripts = [...document.querySelectorAll("script:not([src])")];
  assert.ok(inlineScripts.length > 0);
  for (const script of inlineScripts) new vm.Script(script.textContent);

  for (const route of [
    "/api/auth/me", "/api/admin/employees", "/api/admin/employees/${employeeId.value}",
    "/api/admin/employees/${passwordEmployeeId.value}/reset-password", "/api/admin/employees/${id}/toggle-active"
  ]) assert.ok(html.includes(route), `missing Users page API contract: ${route}`);

  dom.window.close();
});
