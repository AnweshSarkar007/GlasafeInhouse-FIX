const { createClient } = require("@supabase/supabase-js");
const jwt = require("jsonwebtoken");

const supabase = createClient(process.env.SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY);

const AUTH_COOKIE_NAME = "glasafe_auth";
const SESSION_MAX_AGE = 12 * 60 * 60 * 1000;

const EMPLOYEE_SELECT_COLUMNS = "id, employee_name, email, designation, user_role, upload_portal_access, ndr_ofd_rto_access, ops_workspace_access, cod_workspace_access, abc_workspace_access, cs_workspace_access, cod_report_access, abc_report_access, ops_report_access, ofd_ndr_rto_report_access, user_management_access, remark_delete_access, team_performance_access, founder_dashboard_access, instagram_creator_access, instagram_creator_view_access, instagram_creator_edit_access, instagram_creator_decision_access, instagram_creator_approach_access, instagram_creator_negotiation_access, instagram_creator_execution_access, instagram_creator_payment_access, is_active, cod_report_tags, abc_report_tags, cod_c2p_tags, cs_tags, last_login_at, created_at, updated_at";

function normalizeUserRole(value) {
  return String(value || "").trim().toUpperCase() === "ADMIN" ? "ADMIN" : "NON_ADMIN";
}

function getJwtSecret() {
  if (!process.env.JWT_SECRET) {
    throw new Error("JWT_SECRET missing");
  }
  return process.env.JWT_SECRET;
}

function safeUser(row) {
  const userRole = normalizeUserRole(row.user_role);
  const isAdmin = userRole === "ADMIN";
  const flag = (column) => isAdmin || row[column] === true;
  const creatorViewAccess = Object.hasOwn(row, "instagram_creator_view_access")
    ? row.instagram_creator_view_access === true
    : row.instagram_creator_access === true;
  const creatorEditAccess = Object.hasOwn(row, "instagram_creator_edit_access")
    ? row.instagram_creator_edit_access === true
    : row.instagram_creator_access === true;
  const creatorStageAccess = (column) => Object.hasOwn(row, column)
    ? row[column] === true
    : creatorEditAccess;
  return {
    id: row.id,
    employeeName: row.employee_name || "",
    email: row.email || "",
    designation: row.designation || "",
    userRole,
    uploadPortalAccess: flag("upload_portal_access"),
    ndrOfdRtoAccess: flag("ndr_ofd_rto_access"),
    opsWorkspaceAccess: flag("ops_workspace_access"),
    codWorkspaceAccess: flag("cod_workspace_access"),
    abcWorkspaceAccess: flag("abc_workspace_access"),
    csWorkspaceAccess: flag("cs_workspace_access"),
    codReportAccess: flag("cod_report_access"),
    abcReportAccess: flag("abc_report_access"),
    opsReportAccess: flag("ops_report_access"),
    ofdNdrRtoReportAccess: flag("ofd_ndr_rto_report_access"),
    userManagementAccess: flag("user_management_access"),
    remarkDeleteAccess: flag("remark_delete_access"),
    teamPerformanceAccess: flag("team_performance_access"),
    founderDashboardAccess: flag("founder_dashboard_access"),
    // Admins retain page visibility, while Creator writes remain explicit.
    // The legacy flag remains a compatibility fallback during rollout.
    instagramCreatorViewAccess: isAdmin || creatorViewAccess || creatorEditAccess,
    instagramCreatorEditAccess: creatorEditAccess,
    instagramCreatorAccess: creatorEditAccess,
    instagramCreatorDecisionAccess: creatorStageAccess("instagram_creator_decision_access"),
    instagramCreatorApproachAccess: creatorStageAccess("instagram_creator_approach_access"),
    instagramCreatorNegotiationAccess: creatorStageAccess("instagram_creator_negotiation_access"),
    instagramCreatorExecutionAccess: creatorStageAccess("instagram_creator_execution_access"),
    instagramCreatorPaymentAccess: creatorStageAccess("instagram_creator_payment_access"),
    isActive: row.is_active === true,
    codReportTags: Array.isArray(row.cod_report_tags) ? row.cod_report_tags : [],
    abcReportTags: Array.isArray(row.abc_report_tags) ? row.abc_report_tags : [],
    codC2pTags: Array.isArray(row.cod_c2p_tags) ? row.cod_c2p_tags : [],
    csTags: Array.isArray(row.cs_tags) ? row.cs_tags : [],
    lastLoginAt: row.last_login_at || "",
    createdAt: row.created_at || "",
    updatedAt: row.updated_at || ""
  };
}

async function loadEmployeeById(id) {
  const { data, error } = await supabase
    .from("employee_users")
    .select(EMPLOYEE_SELECT_COLUMNS)
    .eq("id", id)
    .single();

  if (error || !data || data.is_active !== true) return null;
  return data;
}

module.exports = {
  AUTH_COOKIE_NAME,
  SESSION_MAX_AGE,
  EMPLOYEE_SELECT_COLUMNS,
  normalizeUserRole,
  getJwtSecret,
  safeUser,
  loadEmployeeById,
  supabase
};
