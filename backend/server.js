const fs = require("fs");
const path = require("path");
require("dotenv").config({
  path: fs.existsSync(path.join(__dirname, ".env"))
    ? path.join(__dirname, ".env")
    : path.join(__dirname, "..", ".env")
});

// Several modules (services/authCore.js among them) build a Supabase client at their own
// module load, and createClient throws a bare "supabaseUrl is required." when the env is
// unset - which on a serverless host surfaces only as an opaque FUNCTION_INVOCATION_FAILED.
// The startup log at the bottom sits inside the `require.main === module` guard and never
// runs there, so name the missing variables here, before the first require that can throw.
if (!process.env.SUPABASE_URL || !process.env.SUPABASE_SERVICE_ROLE_KEY || !process.env.JWT_SECRET) {
  console.error("[startup] Missing required environment variables:", [
    process.env.SUPABASE_URL ? "" : "SUPABASE_URL",
    process.env.SUPABASE_SERVICE_ROLE_KEY ? "" : "SUPABASE_SERVICE_ROLE_KEY",
    process.env.JWT_SECRET ? "" : "JWT_SECRET"
  ].filter(Boolean).join(", "));
}

const express = require("express");
const multer = require("multer");
const csv = require("csv-parser");
const { spawn } = require("child_process");
const crypto = require("crypto");
const bcrypt = require("bcryptjs");
const jwt = require("jsonwebtoken");
const cookieParser = require("cookie-parser");
const cors = require("cors");
const http = require("http");
const { createClient } = require("@supabase/supabase-js");
const reportEngine = require("./services/reportEngine");
const {
  isWorkspaceQueueMatch,
  matchesCourierFilter,
  normalizeCourierFilter,
  normalizeStatusValue
} = require("./services/workspaceOrderFilters");
const {
  classifyMultiSearchTokens,
  matchesMultiSearchTokens
} = require("./services/orderSearch");
const {
  CS_ACTIONS,
  buildCsActionPlan,
  cleanText: cleanCsText,
  getCsActionSummary,
  normalizeCsActionType
} = require("./services/csWorkspace");
const {
  buildSyncSummary,
  extractNumericMarker,
  loadSyncStatuses,
} = require("./services/syncService");
const { getUnmappedShadowfaxStatus } = require("./services/courierStatus");
const founderMetrics = require("./services/founderMetrics");
const incentiveEngine = require("./services/incentiveEngine");
const {
  AUTH_COOKIE_NAME,
  EMPLOYEE_SELECT_COLUMNS,
  normalizeUserRole,
  getJwtSecret,
  safeUser,
  loadEmployeeById
} = require("./services/authCore");
const chatCore = require("./services/chatCore");
const chatConversations = require("./services/chatConversations");
const influencerCore = require("./services/influencerCore");
const {
  initSocket,
  emitToUser,
  emitToConversation,
  joinConversationRoom,
  leaveConversationRoom,
  isUserOnline
} = require("./services/socket");

const app = express();
const PORT = process.env.PORT || 5000;
const FRONTEND_DIR = path.join(__dirname, "..", "frontend");
const FOUNDER_BUILD_DIR = path.join(__dirname, "dist", "founder");
const FOUNDER_BUILD_ENTRY = path.join(FOUNDER_BUILD_DIR, "index.html");
const DEV_FRONTEND_ORIGINS = new Set([
  "http://localhost:3000",
  "http://localhost:5500",
  "http://127.0.0.1:5500"
]);
const FRONTEND_URL = String(process.env.FRONTEND_URL || "").trim();
const ALLOWED_ORIGINS = new Set([
  ...DEV_FRONTEND_ORIGINS,
  "https://glasafe-ops-2.onrender.com",
  ...(FRONTEND_URL ? [FRONTEND_URL] : [])
]);

const supabase = createClient(
  process.env.SUPABASE_URL,
  process.env.SUPABASE_SERVICE_ROLE_KEY
);

const CREATOR_CONTRACT_BUCKET = process.env.CREATOR_CONTRACT_BUCKET || chatConversations.ATTACHMENT_BUCKET;
const CREATOR_AD_RIGHTS_BUCKET = process.env.CREATOR_AD_RIGHTS_BUCKET || "creator-ad-rights-invoices";
const CREATOR_CONTRACT_KEY_PREFIX = "creator-execution-contracts";
const CREATOR_PAYMENT_INVOICE_KEY_PREFIX = "creator-payment-invoices";
const CREATOR_AD_RIGHTS_INVOICE_KEY_PREFIX = "creator-ad-rights-invoices";
const CREATOR_APPROACH_COMMUNICATION_KEY_PREFIX = "creator-approach-communication";
const CREATOR_COMMUNICATION_ALLOWED_EXTENSIONS = new Set([
  ".jpg", ".jpeg", ".png", ".webp", ".gif", ".heic",
  ".pdf", ".doc", ".docx", ".xls", ".xlsx", ".csv", ".txt"
]);
const creatorExecutionUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 20 * 1024 * 1024 },
  fileFilter: (_req, file, callback) => {
    const extension = path.extname(file.originalname || "").toLowerCase();
    const allowedExtensions = new Set([".jpg", ".jpeg", ".png", ".pdf", ".docx"]);
    if (!allowedExtensions.has(extension)) {
      return callback(new Error("Contract must be a JPG, PNG, PDF or DOCX file"));
    }
    callback(null, true);
  }
});
const creatorPaymentUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 20 * 1024 * 1024, files: 51, fields: 20, parts: 71, fieldSize: 256 * 1024 },
  fileFilter: (_req, file, callback) => {
    if (!/^(?:invoice|ad_rights_invoice_[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12})$/i.test(file.fieldname)) {
      return callback(new Error("Unexpected Payment file field"));
    }
    callback(null, true);
  }
});
const creatorApproachCommunicationUpload = multer({
  storage: multer.memoryStorage(),
  limits: { files: 50, fileSize: 20 * 1024 * 1024 },
  fileFilter: (_req, file, callback) => {
    const extension = path.extname(file.originalname || "").toLowerCase();
    if (!CREATOR_COMMUNICATION_ALLOWED_EXTENSIONS.has(extension)) {
      return callback(new Error("Communication files must be images, PDF, Word, Excel, CSV or TXT files"));
    }
    callback(null, true);
  }
});

const ABC_ORDERS_CACHE_TTL_MS = Math.max(Number(process.env.ABC_ORDERS_CACHE_TTL_MS || 10000), 1000);
const ABC_ORDERS_CACHE_MAX_ENTRIES = Math.max(Number(process.env.ABC_ORDERS_CACHE_MAX_ENTRIES || 100), 10);
const REPORT_FACTS_REFRESH_DEBOUNCE_MS = Math.max(Number(process.env.REPORT_FACTS_REFRESH_DEBOUNCE_MS || 1500), 250);

function logServerError(scope, err, extra = {}) {
  const details = {
    scope,
    message: err?.message || String(err),
    code: err?.code || "",
    status: err?.status || err?.statusCode || "",
    details: err?.details || "",
    hint: err?.hint || "",
    name: err?.name || "",
    ...extra
  };
  console.error(`[${scope}]`, details);
}

function perfLog(scope, step, startedAt, extra = {}) {
  const duration_ms = Date.now() - startedAt;
  const parts = [`[perf] scope=${scope}`, `step=${step}`, `duration_ms=${duration_ms}`];
  for (const [k, v] of Object.entries(extra)) {
    parts.push(`${k}=${v}`);
  }
  console.log(parts.join(" "));
}
function isOperationalAuthError(err) {
  const message = String(err?.message || "");
  return (
    message === "Invalid email or password" ||
    message === "JWT_SECRET missing" ||
    message === "SUPABASE_URL missing" ||
    message === "SUPABASE_SERVICE_ROLE_KEY missing"
  );
}

function assertAuthDependencies() {
  if (!process.env.SUPABASE_URL) {
    throw new Error("SUPABASE_URL missing");
  }
  if (!process.env.SUPABASE_SERVICE_ROLE_KEY) {
    throw new Error("SUPABASE_SERVICE_ROLE_KEY missing");
  }
  getJwtSecret();
}

function getMissingRequiredEnvVars() {
  return [
    process.env.SUPABASE_URL ? "" : "SUPABASE_URL",
    process.env.SUPABASE_SERVICE_ROLE_KEY ? "" : "SUPABASE_SERVICE_ROLE_KEY",
    process.env.JWT_SECRET ? "" : "JWT_SECRET"
  ].filter(Boolean);
}

function isAllowedOrigin(origin) {
  if (!origin) return true;
  if (ALLOWED_ORIGINS.has(origin)) return true;
  if (process.env.NODE_ENV !== "production" && /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origin)) {
    return true;
  }
  return false;
}

function usesCrossOriginCookies() {
  return Boolean(FRONTEND_URL);
}

function createCorsOptions(req, callback) {
  const requestOrigin = req.header("Origin");

  // Same-service Render deployment does not need tight cross-origin allowlists.
  // Echo the request origin when present so login and cookie flows work on the
  // current Render hostname without hardcoded URL churn.
  if (!usesCrossOriginCookies()) {
    return callback(null, {
      origin: requestOrigin || false,
      credentials: true,
      methods: ["GET", "POST", "PATCH", "DELETE", "OPTIONS"],
      allowedHeaders: ["Content-Type", "Authorization", "X-ABC-Request-Source", "X-COD-Request-Source"]
    });
  }

  if (!requestOrigin || isAllowedOrigin(requestOrigin)) {
    return callback(null, {
      origin: requestOrigin || false,
      credentials: true,
      methods: ["GET", "POST", "PATCH", "DELETE", "OPTIONS"],
      allowedHeaders: ["Content-Type", "Authorization", "X-ABC-Request-Source", "X-COD-Request-Source"]
    });
  }

  console.warn("[cors] Blocked origin", {
    origin: requestOrigin,
    frontendUrl: FRONTEND_URL,
    path: req.originalUrl
  });
  return callback(new Error("Origin not allowed"));
}

app.use(cors(createCorsOptions));
app.use((req, res, next) => {
  if (req.method === "OPTIONS") {
    return res.sendStatus(204);
  }
  next();
});

app.use(cookieParser());
app.use(express.json());

function sendFrontendFile(fileName) {
  return (_req, res) => {
    res.setHeader("Cache-Control", "no-store, no-cache, must-revalidate, proxy-revalidate");
    res.setHeader("Pragma", "no-cache");
    res.setHeader("Expires", "0");
    res.sendFile(path.join(FRONTEND_DIR, fileName));
  };
}

function founderDashboardUiMode(req) {
  const configured = String(process.env.FOUNDER_DASHBOARD_UI || "legacy").trim().toLowerCase();
  const requested = String(req.query?.ui || "").trim().toLowerCase();
  if (requested === "legacy") return "legacy";
  if (requested === "react" && (configured === "preview" || configured === "react")) return "react";
  return configured === "react" ? "react" : "legacy";
}

function sendFounderDashboard(req, res) {
  if (founderDashboardUiMode(req) !== "react") return sendFrontendFile("founder-dashboard.html")(req, res);
  if (!fs.existsSync(FOUNDER_BUILD_ENTRY)) {
    return res.status(503).type("text").send("Founder Dashboard React build is unavailable. Set FOUNDER_DASHBOARD_UI=legacy to use the legacy dashboard.");
  }
  res.setHeader("Cache-Control", "no-store, no-cache, must-revalidate, proxy-revalidate");
  res.setHeader("Pragma", "no-cache");
  res.setHeader("Expires", "0");
  return res.sendFile(FOUNDER_BUILD_ENTRY);
}

app.get("/api/chat/directory", requireAuth, async (req, res) => {
  try {
    const directory = await chatCore.getDirectory(req.user.id);
    const withPresence = directory.map(emp => ({
      ...emp,
      online: isUserOnline(emp.id)
    }));
    res.json({ success: true, data: withPresence });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

function creatorApiError(res, error) {
  if (error instanceof influencerCore.CreatorError) {
    return res.status(error.status).json({ success: false, error: error.message });
  }
  console.error("[creators] Unexpected error", { name: error?.name, code: error?.code });
  return res.status(500).json({ success: false, error: "Could not save or load creators. Please try again." });
}

// CORS is permissive for the single-service app and is not a CSRF boundary.
// Cookie-authenticated writes must originate from this site or the configured frontend.
function requireCreatorWriteOrigin(req, res, next) {
  const source = req.get("Origin") || req.get("Referer");
  try {
    const origin = new URL(source);
    const host = String(req.get("Host") || "").toLowerCase();
    // Render terminates TLS before Express; NODE_ENV does not describe the browser's scheme.
    const localHost = /^(?:localhost|127\.0\.0\.1|\[::1\])(?::\d+)?$/.test(host);
    const sameOrigin = origin.host.toLowerCase() === host &&
      origin.protocol === (localHost ? "http:" : "https:");
    const configuredFrontend = FRONTEND_URL && origin.origin === new URL(FRONTEND_URL).origin;
    const devFrontend = process.env.NODE_ENV !== "production" && DEV_FRONTEND_ORIGINS.has(origin.origin);
    if (sameOrigin || configuredFrontend || devFrontend) return next();
  } catch { /* A missing or malformed origin is never trusted for a write. */ }
  return res.status(403).json({ success: false, error: "Creator save origin not allowed" });
}

function requireInstagramCreatorViewAccess(req, res, next) {
  if (req.user?.instagramCreatorViewAccess !== true) {
    return res.status(403).json({ success: false, error: "Instagram Creator View Access required" });
  }
  next();
}

function requireInstagramCreatorViewOrFounderAccess(req, res, next) {
  if (req.user?.userRole === "ADMIN") return next();
  return requireInstagramCreatorViewAccess(req, res, next);
}

function requireInstagramCreatorEditAccess(req, res, next) {
  if (req.user?.instagramCreatorEditAccess !== true) {
    return res.status(403).json({ success: false, error: "Instagram Creator Edit Access required" });
  }
  next();
}

function requireInstagramCreatorStageAccess(userKey, label) {
  return (req, res, next) => {
    if (req.user?.instagramCreatorViewAccess !== true || req.user?.[userKey] !== true) {
      return res.status(403).json({ success: false, error: `Instagram Creator ${label} Access required` });
    }
    next();
  };
}

const requireInstagramCreatorDecisionAccess = requireInstagramCreatorStageAccess("instagramCreatorDecisionAccess", "Decision");
const requireInstagramCreatorApproachAccess = requireInstagramCreatorStageAccess("instagramCreatorApproachAccess", "Approach");
const requireInstagramCreatorNegotiationAccess = requireInstagramCreatorStageAccess("instagramCreatorNegotiationAccess", "Negotiation");
const requireInstagramCreatorExecutionAccess = requireInstagramCreatorStageAccess("instagramCreatorExecutionAccess", "Execution");
const requireInstagramCreatorPaymentAccess = requireInstagramCreatorStageAccess("instagramCreatorPaymentAccess", "Payment");

// Split creator directory and work-record API. SQL rollout is additive and
// remains a manual Supabase operation; legacy /api/influencers routes are kept
// during the UI/data migration.
app.get("/api/creator-profiles", requireAuth, requireInstagramCreatorViewAccess, async (req, res) => {
  try {
    res.json({ success: true, ...(await influencerCore.listCreatorProfiles(supabase, req.query)) });
  } catch (error) { creatorApiError(res, error); }
});

app.get("/api/creator-works", requireAuth, requireInstagramCreatorViewAccess, async (req, res) => {
  try {
    res.json({ success: true, ...(await influencerCore.listCreatorWorkDirectory(supabase, req.query)) });
  } catch (error) { creatorApiError(res, error); }
});

app.get("/api/creator-works/founder-decisions", requireAuth, requireAdminFounderDashboardAccess, async (req, res) => {
  try {
    res.json({ success: true, data: await influencerCore.listCreatorFounderDecisionQueue(supabase) });
  } catch (error) { creatorApiError(res, error); }
});

app.patch("/api/creator-works/:id/founder-decision", requireAuth, requireAdminFounderDashboardAccess, requireCreatorWriteOrigin, async (req, res) => {
  try {
    const data = await influencerCore.decideCreatorWork(supabase, req.params.id, req.body, req.user?.id);
    res.json({ success: true, data });
  } catch (error) { creatorApiError(res, error); }
});

app.patch("/api/creator-works/:id/team-response", requireAuth, requireInstagramCreatorNegotiationAccess, requireCreatorWriteOrigin, async (req, res) => {
  try {
    const data = await influencerCore.respondToCreatorWorkOffer(supabase, req.params.id, req.body, req.user?.id);
    res.json({ success: true, data });
  } catch (error) { creatorApiError(res, error); }
});

app.patch("/api/creator-works/:id/assignment", requireAuth, requireInstagramCreatorEditAccess, requireCreatorWriteOrigin, async (req, res) => {
  try {
    const data = await influencerCore.reassignCreatorWork(supabase, req.params.id, req.body, req.user?.id);
    res.json({ success: true, data });
  } catch (error) { creatorApiError(res, error); }
});

app.get("/api/creator-works/:id/history", requireAuth, requireInstagramCreatorViewOrFounderAccess, async (req, res) => {
  try {
    const history = await influencerCore.getCreatorWorkHistory(supabase, req.params.id);
    res.json({ success: true, data: history });
  } catch (error) { creatorApiError(res, error); }
});

app.get("/api/creator-works/:id", requireAuth, requireInstagramCreatorViewOrFounderAccess, async (req, res) => {
  try {
    const work = await influencerCore.getCreatorWork(supabase, req.params.id);
    res.json({ success: true, data: work });
  } catch (error) { creatorApiError(res, error); }
});

app.post("/api/creator-profiles", requireAuth, requireInstagramCreatorEditAccess, requireCreatorWriteOrigin, async (req, res) => {
  try {
    const profile = await influencerCore.createCreatorProfile(supabase, req.body?.profile || req.body);
    res.status(201).json({ success: true, data: profile });
  } catch (error) { creatorApiError(res, error); }
});

app.patch("/api/creator-profiles/:id", requireAuth, requireInstagramCreatorEditAccess, requireCreatorWriteOrigin, async (req, res) => {
  try {
    const profile = await influencerCore.updateCreatorProfile(supabase, req.params.id, req.body?.profile || req.body);
    res.json({ success: true, data: profile });
  } catch (error) { creatorApiError(res, error); }
});

app.get("/api/creator-profiles/:id", requireAuth, requireInstagramCreatorViewAccess, async (req, res) => {
  try {
    const profile = await influencerCore.getCreatorProfile(supabase, req.params.id);
    res.json({ success: true, data: profile });
  } catch (error) { creatorApiError(res, error); }
});

app.get("/api/creator-profiles/:id/works", requireAuth, requireInstagramCreatorViewAccess, async (req, res) => {
  try {
    const data = await influencerCore.listCreatorWorks(supabase, req.params.id);
    res.json({ success: true, data });
  } catch (error) { creatorApiError(res, error); }
});

app.get("/api/creator-profiles/:id/followups", requireAuth, requireInstagramCreatorViewAccess, async (req, res) => {
  try {
    res.json({ success: true, ...(await influencerCore.listCreatorProfileFollowups(supabase, req.params.id, req.query)) });
  } catch (error) { creatorApiError(res, error); }
});

app.post("/api/creator-profiles/:id/followups", requireAuth, requireInstagramCreatorEditAccess, requireCreatorWriteOrigin, async (req, res) => {
  try {
    const data = await influencerCore.addCreatorProfileFollowup(supabase, req.params.id, req.body);
    res.status(201).json({ success: true, data });
  } catch (error) { creatorApiError(res, error); }
});

app.delete("/api/creator-profiles/:id/followups/:followupId", requireAuth, requireInstagramCreatorEditAccess, requireCreatorWriteOrigin, async (req, res) => {
  try {
    const data = await influencerCore.deleteCreatorProfileFollowup(supabase, req.params.id, req.params.followupId);
    res.json({ success: true, data });
  } catch (error) { creatorApiError(res, error); }
});

app.post("/api/creator-profiles/:id/works", requireAuth, requireInstagramCreatorEditAccess, requireCreatorWriteOrigin, async (req, res) => {
  try {
    const work = await influencerCore.createCreatorWork(supabase, req.params.id, req.body, req.user?.id);
    res.status(201).json({ success: true, data: work });
  } catch (error) { creatorApiError(res, error); }
});

app.get("/api/influencers", requireAuth, requireInstagramCreatorViewAccess, async (req, res) => {
  try {
    const result = await influencerCore.listCreators(supabase, req.query);
    res.json({ success: true, ...result });
  } catch (error) { creatorApiError(res, error); }
});

app.get("/api/influencers/products", requireAuth, requireInstagramCreatorViewAccess, async (req, res) => {
  try {
    const products = await influencerCore.listDispatchProducts(supabase);
    res.json({ success: true, data: products });
  } catch (error) { creatorApiError(res, error); }
});

app.get("/api/influencers/metrics", requireAuth, requireAdminFounderDashboardAccess, async (req, res) => {
  try {
    const metrics = await influencerCore.getCreatorMetrics(supabase);
    res.json({ success: true, data: metrics });
  } catch (error) { creatorApiError(res, error); }
});

app.get("/api/influencers/metrics/availability", requireAuth, requireInstagramCreatorViewAccess, async (req, res) => {
  try {
    await influencerCore.getCreatorMetrics(supabase);
    res.json({ success: true, ready: true });
  } catch (error) { creatorApiError(res, error); }
});

app.get("/api/influencers/accepted-details/availability", requireAuth, requireInstagramCreatorViewAccess, async (req, res) => {
  try {
    const ready = await influencerCore.acceptedDetailsAvailable(supabase);
    res.json({ success: true, ready });
  } catch (error) { creatorApiError(res, error); }
});

app.get("/api/influencers/quotation-status/availability", requireAuth, requireAdminFounderDashboardAccess, async (req, res) => {
  try {
    const ready = await influencerCore.quotationStatusAvailable(supabase);
    res.json({ success: true, ready });
  } catch (error) { creatorApiError(res, error); }
});

app.get("/api/influencers/founder-price/availability", requireAuth, requireAdminFounderDashboardAccess, async (req, res) => {
  try {
    const ready = await influencerCore.founderPriceAvailable(supabase);
    res.json({ success: true, ready });
  } catch (error) { creatorApiError(res, error); }
});

app.get("/api/influencers/team-negotiations/availability", requireAuth, requireInstagramCreatorViewAccess, async (req, res) => {
  try {
    const ready = await influencerCore.teamNegotiationAvailable(supabase);
    res.json({ success: true, ready });
  } catch (error) { creatorApiError(res, error); }
});

app.get("/api/influencers/team-negotiations", requireAuth, requireInstagramCreatorViewAccess, async (req, res) => {
  try {
    const data = await influencerCore.listTeamNegotiations(supabase);
    res.json({ success: true, data });
  } catch (error) { creatorApiError(res, error); }
});

app.get("/api/influencers/founder-approval-count", requireAuth, requireAdminFounderDashboardAccess, async (req, res) => {
  try {
    const count = await influencerCore.getFounderApprovalCount(supabase);
    res.json({ success: true, data: { count } });
  } catch (error) { creatorApiError(res, error); }
});

app.get("/api/influencers/ad-rights-approvals", requireAuth, requireAdminFounderDashboardAccess, async (req, res) => {
  try { res.json({ success: true, data: await influencerCore.listAdRightsApprovals(supabase) }); }
  catch (error) { creatorApiError(res, error); }
});

app.post("/api/influencers/:id/ad-rights-approvals", requireAuth, requireInstagramCreatorPaymentAccess, requireCreatorWriteOrigin, async (req, res) => {
  try { res.json({ success: true, data: await influencerCore.requestAdRightsApproval(supabase, req.params.id, req.body, req.user?.id) }); }
  catch (error) { creatorApiError(res, error); }
});

app.patch("/api/influencers/:id/ad-rights-approvals/:entryId", requireAuth, requireAdminFounderDashboardAccess, requireCreatorWriteOrigin, async (req, res) => {
  try { res.json({ success: true, data: await influencerCore.decideAdRightsApproval(supabase, req.params.id, { ...req.body, entry_id: req.params.entryId }, req.user?.id) }); }
  catch (error) { creatorApiError(res, error); }
});

app.patch("/api/influencers/:id/followups/:followupId/team-response", requireAuth, requireInstagramCreatorNegotiationAccess, requireCreatorWriteOrigin, async (req, res) => {
  try {
    const updated = await influencerCore.respondToFounderOffer(supabase, req.params.id, req.params.followupId, req.body);
    res.json({ success: true, data: updated });
  } catch (error) { creatorApiError(res, error); }
});

app.get("/api/influencers/lookup", requireAuth, requireInstagramCreatorViewAccess, async (req, res) => {
  try {
    const creator = await influencerCore.findCreatorByInstagramUsername(supabase, req.query.instagram_username);
    res.json({ success: true, data: creator });
  } catch (error) { creatorApiError(res, error); }
});

app.get("/api/influencers/history", requireAuth, requireInstagramCreatorViewAccess, async (req, res) => {
  try {
    const history = await influencerCore.getCreatorHistory(supabase, req.query.instagram_username);
    res.json({ success: true, data: history });
  } catch (error) { creatorApiError(res, error); }
});

app.get("/api/influencers/:id", requireAuth, requireInstagramCreatorViewAccess, async (req, res) => {
  try {
    const creator = await influencerCore.getCreator(supabase, req.params.id);
    res.json({ success: true, data: creator });
  } catch (error) { creatorApiError(res, error); }
});

app.post("/api/influencers", requireAuth, requireInstagramCreatorEditAccess, requireCreatorWriteOrigin, async (req, res) => {
  try {
    const created = await influencerCore.createCreator(supabase, req.body);
    res.status(201).json({ success: true, data: created });
  } catch (error) { creatorApiError(res, error); }
});

app.patch("/api/influencers/:id", requireAuth, requireInstagramCreatorEditAccess, requireCreatorWriteOrigin, async (req, res) => {
  try {
    const updated = await influencerCore.updateCreator(supabase, req.params.id, req.body);
    res.json({ success: true, data: updated });
  } catch (error) { creatorApiError(res, error); }
});

app.patch("/api/influencers/:id/approach", requireAuth, requireInstagramCreatorApproachAccess, requireCreatorWriteOrigin, (req, res) => {
  creatorApproachCommunicationUpload.array("communication_files", 50)(req, res, async uploadError => {
    if (uploadError) {
      return res.status(400).json({
        success: false,
        error: uploadError.code === "LIMIT_FILE_SIZE"
          ? "Each communication file must be 20 MB or smaller"
          : uploadError.code === "LIMIT_FILE_COUNT"
            ? "You can upload up to 50 communication files"
            : uploadError.message || "Communication file upload failed"
      });
    }

    const uploadedPaths = [];
    try {
      if (!(req.files || []).length) {
        return res.status(400).json({ success: false, error: "Upload at least one communication screenshot or supporting file before saving." });
      }
      let quote = req.body.quote;
      if (typeof quote === "string") {
        try { quote = JSON.parse(quote); } catch { return res.status(400).json({ success: false, error: "First quote must be valid JSON" }); }
      }
      const communicationFiles = (req.files || []).map(file => {
        const pathKey = `${CREATOR_APPROACH_COMMUNICATION_KEY_PREFIX}/${crypto.randomUUID()}-${sanitizeAttachmentName(file.originalname)}`;
        uploadedPaths.push(pathKey);
        return { id: crypto.randomUUID(), path: pathKey, file_name: file.originalname, content_type: file.mimetype || "application/octet-stream", size: file.size };
      });
      for (const [index, file] of (req.files || []).entries()) {
        const { error: storageError } = await supabase.storage
          .from(CREATOR_CONTRACT_BUCKET)
          .upload(communicationFiles[index].path, file.buffer, {
            contentType: file.mimetype || "application/octet-stream",
            upsert: false
          });
        if (storageError) throw storageError;
      }

      const approachPayload = {
        ...req.body,
        quote
      };
      approachPayload.communication_files = communicationFiles;
      const updated = await influencerCore.updateCreatorApproach(supabase, req.params.id, approachPayload);
      res.json({ success: true, data: updated });
    } catch (error) {
      if (uploadedPaths.length) await supabase.storage.from(CREATOR_CONTRACT_BUCKET).remove(uploadedPaths).catch(() => {});
      creatorApiError(res, error);
    }
  });
});

app.patch("/api/influencers/:id/negotiation", requireAuth, requireInstagramCreatorNegotiationAccess, requireCreatorWriteOrigin, async (req, res) => {
  try {
    const updated = await influencerCore.updateCreatorWorkflowNegotiation(supabase, req.params.id, req.body, req.user?.id);
    res.json({ success: true, data: updated });
  } catch (error) { creatorApiError(res, error); }
});

app.patch("/api/influencers/:id/negotiation/rejection", requireAuth, requireInstagramCreatorNegotiationAccess, requireCreatorWriteOrigin, async (req, res) => {
  try {
    const updated = await influencerCore.rejectCreatorNegotiation(supabase, req.params.id, req.body?.rejection_reason, req.user?.id);
    res.json({ success: true, data: updated });
  } catch (error) { creatorApiError(res, error); }
});

app.patch("/api/influencers/:id/negotiation/founder-confirmation", requireAuth, requireAdminFounderDashboardAccess, requireCreatorWriteOrigin, async (req, res) => {
  try {
    const updated = await influencerCore.confirmCreatorWorkflowNegotiation(supabase, req.params.id, req.user?.id);
    res.json({ success: true, data: updated });
  } catch (error) { creatorApiError(res, error); }
});

app.patch("/api/influencers/:id/negotiation/founder-rejection", requireAuth, requireAdminFounderDashboardAccess, requireCreatorWriteOrigin, async (req, res) => {
  try {
    const updated = await influencerCore.rejectCreatorWorkflowNegotiation(supabase, req.params.id, req.body?.rejection_reason, req.user?.id);
    res.json({ success: true, data: updated });
  } catch (error) { creatorApiError(res, error); }
});

app.patch("/api/influencers/:id/execution", requireAuth, requireInstagramCreatorExecutionAccess, requireCreatorWriteOrigin, (req, res) => {
  creatorExecutionUpload.single("contract")(req, res, async uploadError => {
    if (uploadError) {
      return res.status(400).json({
        success: false,
        error: uploadError.code === "LIMIT_FILE_SIZE"
          ? "Contract file must be 20 MB or smaller"
          : uploadError.message || "Contract upload failed"
      });
    }

    let contractPath = null;
    try {
      let products;
      try {
        products = JSON.parse(String(req.body.products || ""));
      } catch {
        return res.status(400).json({ success: false, error: "Products to dispatch must be valid JSON" });
      }

      if (req.file) {
        contractPath = `${CREATOR_CONTRACT_KEY_PREFIX}/${crypto.randomUUID()}-${sanitizeAttachmentName(req.file.originalname)}`;
        const { error: storageError } = await supabase.storage
          .from(CREATOR_CONTRACT_BUCKET)
          .upload(contractPath, req.file.buffer, {
            contentType: req.file.mimetype || "application/octet-stream",
            upsert: false
          });
        if (storageError) throw storageError;
      }

      const saved = await influencerCore.updateCreatorExecution(supabase, req.params.id, {
        products,
        ...(req.file ? { contract_path: contractPath, contract_file_name: req.file.originalname } : {}),
        tracking_link: req.body.tracking_link,
        dispatch_date: req.body.dispatch_date,
        product_reached_date: req.body.product_reached_date,
        execution_link: req.body.execution_link,
        execution_date: req.body.execution_date,
        product_cost: req.body.product_cost,
        delivery_cost: req.body.delivery_cost,
        advance: req.body.advance
      });
      res.json({ success: true, data: saved });
    } catch (error) {
      if (contractPath) await supabase.storage.from(CREATOR_CONTRACT_BUCKET).remove([contractPath]).catch(() => {});
      creatorApiError(res, error);
    }
  });
});

function paymentFileContentType(buffer) {
  if (buffer.subarray(0, 5).toString() === "%PDF-") return "application/pdf";
  if (buffer.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))) return "image/png";
  if (buffer[0] === 255 && buffer[1] === 216 && buffer[2] === 255) return "image/jpeg";
  if (/^GIF8[79]a$/.test(buffer.subarray(0, 6).toString())) return "image/gif";
  if (buffer.subarray(0, 4).toString() === "RIFF" && buffer.subarray(8, 12).toString() === "WEBP") return "image/webp";
  return "application/octet-stream";
}

app.patch("/api/influencers/:id/payment", requireAuth, requireInstagramCreatorPaymentAccess, requireCreatorWriteOrigin, (req, res) => {
  creatorPaymentUpload.any()(req, res, async uploadError => {
    if (uploadError) {
      return res.status(400).json({
        success: false,
        error: uploadError.code === "LIMIT_FILE_SIZE"
          ? "Each Payment file must be 20 MB or smaller"
          : uploadError.message || "Payment file upload failed"
      });
    }

    const uploadedPaths = new Map();
    const outcome = { cleanupSafe: true };
    try {
      let invoicePath = null;
      const uploads = {};
      const fields = new Set();
      for (const file of req.files || []) {
        const field = file.fieldname.toLowerCase();
        if (fields.has(field)) throw new influencerCore.CreatorError("Duplicate Payment file field");
        fields.add(field);
        if (field !== "invoice" && req.body.ad_rights_invoice_version !== "1") throw new influencerCore.CreatorError("AD Rights invoice version 1 is required");
      }
      for (const file of req.files || []) {
        const fileName = sanitizeAttachmentName(file.originalname);
        const generalInvoice = file.fieldname.toLowerCase() === "invoice";
        const prefix = generalInvoice ? CREATOR_PAYMENT_INVOICE_KEY_PREFIX : CREATOR_AD_RIGHTS_INVOICE_KEY_PREFIX;
        const bucket = generalInvoice ? CREATOR_CONTRACT_BUCKET : CREATOR_AD_RIGHTS_BUCKET;
        const storagePath = `${prefix}/${crypto.randomUUID()}-${fileName}`;
        const contentType = generalInvoice ? file.mimetype || "application/octet-stream" : paymentFileContentType(file.buffer);
        const { error: storageError } = await supabase.storage
          .from(bucket)
          .upload(storagePath, file.buffer, {
            contentType,
            upsert: false
          });
        if (storageError) throw storageError;
        if (!uploadedPaths.has(bucket)) uploadedPaths.set(bucket, []);
        uploadedPaths.get(bucket).push(storagePath);
        if (file.fieldname.toLowerCase() === "invoice") invoicePath = storagePath;
        else uploads[file.fieldname.slice("ad_rights_invoice_".length).toLowerCase()] = {
          path: storagePath, file_name: file.originalname, content_type: contentType, size: file.size
        };
      }

      const saved = await influencerCore.updateCreatorPayment(supabase, req.params.id, {
        contract_date: req.body.contract_date,
        payment_terms: req.body.payment_terms,
        unpaid_amount: req.body.unpaid_amount,
        unpaid_payment_date: req.body.unpaid_payment_date,
        invoice_path: invoicePath,
        ...(Object.hasOwn(req.body, "ad_rights_invoice_version") ? { ad_rights_invoice_version: req.body.ad_rights_invoice_version } : {}),
        ...(Object.hasOwn(req.body, "ad_rights_baseline") ? { ad_rights_baseline: req.body.ad_rights_baseline } : {}),
        ...(Object.hasOwn(req.body, "ad_rights_entries") ? { ad_rights_entries: req.body.ad_rights_entries } : {}),
        ...(Object.hasOwn(req.body, "ad_rights_rate") ? { ad_rights_rate: req.body.ad_rights_rate } : {}),
        ...(Object.hasOwn(req.body, "ad_rights_months") ? { ad_rights_months: req.body.ad_rights_months } : {}),
      }, uploads, outcome);
      res.json({ success: true, data: saved });
    } catch (error) {
      if (outcome.cleanupSafe) {
        for (const [bucket, paths] of uploadedPaths) await supabase.storage.from(bucket).remove(paths).catch(() => {});
      }
      creatorApiError(res, error);
    }
  });
});

app.get("/api/influencers/:id/ad-rights-invoices/:entryId", requireAuth, requireInstagramCreatorViewAccess, async (req, res) => {
  try {
    const invoice = await influencerCore.getCreatorAdRightsInvoice(supabase, req.params.id, req.params.entryId);
    const inline = ["application/pdf", "image/png", "image/jpeg", "image/gif", "image/webp"].includes(invoice.content_type);
    const { data, error } = await supabase.storage.from(CREATOR_AD_RIGHTS_BUCKET)
      .createSignedUrl(invoice.path, 300, inline ? {} : { download: invoice.file_name || true });
    if (error || !data?.signedUrl) throw error || new Error("Could not create AD Rights invoice link");
    res.json({ success: true, data: { url: data.signedUrl, download: !inline } });
  } catch (error) { creatorApiError(res, error); }
});

app.get("/api/influencers/:id/payment-documents/:documentType", requireAuth, requireInstagramCreatorViewAccess, async (req, res) => {
  try {
    const pathKey = await influencerCore.getCreatorPaymentDocumentPath(supabase, req.params.id, req.params.documentType);
    const { data, error } = await supabase.storage
      .from(CREATOR_CONTRACT_BUCKET)
      .createSignedUrl(pathKey, 300);
    if (error || !data?.signedUrl) throw error || new Error("Could not create Payment document link");
    res.json({ success: true, data: { url: data.signedUrl } });
  } catch (error) { creatorApiError(res, error); }
});

app.get("/api/influencers/:id/execution-contract", requireAuth, requireInstagramCreatorViewAccess, async (req, res) => {
  try {
    const pathKey = await influencerCore.getCreatorExecutionContractPath(supabase, req.params.id);
    const { data, error } = await supabase.storage
      .from(CREATOR_CONTRACT_BUCKET)
      .createSignedUrl(pathKey, 300);
    if (error || !data?.signedUrl) throw error || new Error("Could not create Execution contract link");
    res.json({ success: true, data: { url: data.signedUrl } });
  } catch (error) { creatorApiError(res, error); }
});

app.get("/api/influencers/:id/approach-communication/:fileId", requireAuth, requireInstagramCreatorViewAccess, async (req, res) => {
  try {
    const pathKey = await influencerCore.getCreatorApproachCommunicationFilePath(supabase, req.params.id, req.params.fileId);
    const { data, error } = await supabase.storage
      .from(CREATOR_CONTRACT_BUCKET)
      .createSignedUrl(pathKey, 300);
    if (error || !data?.signedUrl) throw error || new Error("Could not create communication file link");
    res.json({ success: true, data: { url: data.signedUrl } });
  } catch (error) { creatorApiError(res, error); }
});

app.delete("/api/influencers/:id", requireAuth, requireInstagramCreatorEditAccess, requireCreatorWriteOrigin, async (req, res) => {
  try {
    const deleted = await influencerCore.deleteCreator(supabase, req.params.id);
    res.json({ success: true, data: deleted });
  } catch (error) { creatorApiError(res, error); }
});

app.patch("/api/influencers/:id/metrics", requireAuth, requireInstagramCreatorEditAccess, requireCreatorWriteOrigin, async (req, res) => {
  try {
    const metrics = await influencerCore.updateCreatorMetrics(supabase, req.params.id, req.body);
    res.json({ success: true, data: metrics });
  } catch (error) { creatorApiError(res, error); }
});

app.patch("/api/influencers/:id/accepted-details", requireAuth, requireInstagramCreatorEditAccess, requireCreatorWriteOrigin, async (req, res) => {
  try {
    const details = await influencerCore.updateAcceptedCreatorDetails(supabase, req.params.id, req.body);
    res.json({ success: true, data: details });
  } catch (error) { creatorApiError(res, error); }
});

app.patch("/api/influencers/:id/quotation-status", requireAuth, requireInstagramCreatorDecisionAccess, requireCreatorWriteOrigin, async (req, res) => {
  try {
    const updated = await influencerCore.updateCreatorQuotationStatus(supabase, req.params.id, req.body, req.user?.id);
    res.json({ success: true, data: updated });
  } catch (error) { creatorApiError(res, error); }
});

app.patch("/api/influencers/:id/followups/:followupId/founder-price", requireAuth, requireAdminFounderDashboardAccess, requireCreatorWriteOrigin, async (req, res) => {
  try {
    const updated = await influencerCore.updateFollowupFounderPrice(supabase, req.params.id, req.params.followupId, req.body);
    res.json({ success: true, data: updated });
  } catch (error) { creatorApiError(res, error); }
});

app.get("/api/influencers/:id/followups", requireAuth, requireInstagramCreatorViewAccess, async (req, res) => {
  try {
    const result = await influencerCore.listFollowups(supabase, req.params.id, req.query);
    res.json({ success: true, ...result });
  } catch (error) { creatorApiError(res, error); }
});

app.post("/api/influencers/:id/followups", requireAuth, requireInstagramCreatorEditAccess, requireCreatorWriteOrigin, async (req, res) => {
  try {
    const created = await influencerCore.addFollowup(supabase, req.params.id, req.body);
    res.status(201).json({ success: true, data: created });
  } catch (error) { creatorApiError(res, error); }
});

app.delete("/api/influencers/:id/followups/:followupId", requireAuth, requireInstagramCreatorEditAccess, requireCreatorWriteOrigin, async (req, res) => {
  try {
    const deleted = await influencerCore.deleteFollowup(supabase, req.params.id, req.params.followupId);
    res.json({ success: true, data: deleted });
  } catch (error) { creatorApiError(res, error); }
});

// Directory lookup used to enrich conversations with names/presence, keyed by
// user id - shared by the 1:1-peer case and by every group member.
async function enrichWithDirectory(conversations, viewerId) {
  const directory = await chatCore.getDirectory(viewerId);
  const byId = new Map(directory.map((emp) => [emp.id, emp]));
  byId.set(viewerId, { employee_name: "You", designation: "" });

  return conversations.map((convo) => {
    const memberProfiles = convo.memberIds
      .filter((id) => id !== viewerId)
      .map((id) => {
        const emp = byId.get(id);
        return {
          userId: id,
          employeeName: emp ? emp.employee_name : "Unknown",
          designation: emp ? emp.designation : "",
          online: isUserOnline(id)
        };
      });

    if (convo.isGroup) {
      const lastSender = byId.get(convo.lastMessageSenderId);
      return {
        ...convo,
        members: memberProfiles,
        lastMessageSenderName: lastSender ? lastSender.employee_name : null
      };
    }

    const peer = byId.get(convo.peerId);
    return {
      ...convo,
      peerId: convo.peerId,
      employee_name: peer ? peer.employee_name : "Unknown",
      designation: peer ? peer.designation : "",
      online: convo.peerId && isUserOnline(convo.peerId),
      members: memberProfiles
    };
  });
}

app.get("/api/chat/conversations", requireAuth, async (req, res) => {
  try {
    const conversations = await chatConversations.getConversationsForUser(req.user.id);
    const enriched = await enrichWithDirectory(conversations, req.user.id);
    res.json({ success: true, data: enriched });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// Get-or-create the 1:1 conversation with peerId. The compose picker only
// knows a person, not a conversation id, so it calls this before opening a thread.
app.post("/api/chat/conversations/direct", requireAuth, async (req, res) => {
  try {
    const { peerId } = req.body;
    const conversation = await chatConversations.createDirectConversation(req.user.id, peerId);
    // Pulls both members' already-connected sockets into the room immediately,
    // so a newly created thread realtimes without either side reloading.
    joinConversationRoom(conversation.id, req.user.id);
    joinConversationRoom(conversation.id, peerId);
    res.json({ success: true, data: conversation });
  } catch (err) {
    res.status(400).json({ success: false, error: err.message });
  }
});

app.post("/api/chat/conversations/group", requireAuth, async (req, res) => {
  try {
    const { title, memberIds } = req.body;
    const conversation = await chatConversations.createGroupConversation(req.user.id, { title, memberIds });
    joinConversationRoom(conversation.id, req.user.id);
    for (const id of memberIds || []) joinConversationRoom(conversation.id, id);
    res.json({ success: true, data: conversation });
  } catch (err) {
    res.status(400).json({ success: false, error: err.message });
  }
});

// Any current member may add someone else to a group.
app.post("/api/chat/conversations/:id/members", requireAuth, async (req, res) => {
  try {
    const { userId } = req.body;
    await chatConversations.addMember(req.params.id, userId, req.user.id);
    joinConversationRoom(req.params.id, userId);
    res.json({ success: true });
  } catch (err) {
    res.status(400).json({ success: false, error: err.message });
  }
});

// Only a conversation admin may remove someone else.
app.delete("/api/chat/conversations/:id/members/:userId", requireAuth, async (req, res) => {
  try {
    await chatConversations.removeMember(req.params.id, req.params.userId, req.user.id);
    leaveConversationRoom(req.params.id, req.params.userId);
    res.json({ success: true });
  } catch (err) {
    res.status(400).json({ success: false, error: err.message });
  }
});

app.post("/api/chat/conversations/:id/leave", requireAuth, async (req, res) => {
  try {
    await chatConversations.leaveConversation(req.params.id, req.user.id);
    leaveConversationRoom(req.params.id, req.user.id);
    res.json({ success: true });
  } catch (err) {
    res.status(400).json({ success: false, error: err.message });
  }
});

app.get("/api/chat/conversations/:id/members", requireAuth, async (req, res) => {
  try {
    const members = await chatConversations.getConversationMembers(req.params.id, req.user.id);
    res.json({ success: true, data: members });
  } catch (err) {
    res.status(/Not a member/i.test(err.message || "") ? 403 : 500).json({ success: false, error: err.message });
  }
});

// Hides the conversation from this user's list only. Despite the DELETE verb it
// removes nothing from chat_messages - the history stays intact.
app.delete("/api/chat/conversations/:id", requireAuth, async (req, res) => {
  try {
    await chatConversations.hideConversation(req.params.id, req.user.id);
    res.json({ success: true });
  } catch (err) {
    res.status(400).json({ success: false, error: err.message });
  }
});

app.get("/api/chat/threads/:id", requireAuth, async (req, res) => {
  try {
    const { id } = req.params;
    const { before, limit } = req.query;
    const messages = await chatConversations.getThreadMessages(id, {
      viewerId: req.user.id,
      limit: Math.min(parseInt(limit) || 50, 100),
      before: before || null
    });
    res.json({ success: true, data: messages });
  } catch (err) {
    res.status(/Not a member/i.test(err.message || "") ? 403 : 500).json({ success: false, error: err.message });
  }
});

app.get("/api/chat/unread-count", requireAuth, async (req, res) => {
  try {
    const counts = await chatConversations.getUnreadCounts(req.user.id);
    res.json({ success: true, ...counts });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

app.post("/api/chat/conversations/:id/read", requireAuth, async (req, res) => {
  try {
    await chatConversations.markConversationRead(req.params.id, req.user.id);
    res.json({ success: true });
  } catch (err) {
    res.status(400).json({ success: false, error: err.message });
  }
});

app.get("/api/chat/tasks", requireAuth, async (req, res) => {
  try {
    const scope = String(req.query.scope || "assigned-to-me");
    if (!["self", "assigned-to-me", "others"].includes(scope)) {
      return res.status(400).json({ success: false, error: "Invalid task scope" });
    }
    const tasks = await chatCore.getTasks(req.user.id, { scope });
    res.json({ success: true, data: tasks });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

app.post("/api/chat/messages", requireAuth, async (req, res) => {
  try {
    const { conversationId, body } = req.body;
    const msg = await chatConversations.sendMessage(req.user.id, conversationId, body);
    // Mirrors the socket message:send handler - without this, a sender on the
    // REST fallback path (socket down) never tells the room a message arrived.
    emitToConversation(conversationId, "message:new", msg);
    res.json({ success: true, data: msg });
  } catch (err) {
    res.status(400).json({ success: false, error: err.message });
  }
});

// Order lookup for task tags. The prefix is deliberately limited to digits so
// the endpoint can use the indexed order_id_clean prefix search safely.
app.get("/api/chat/order-search", requireAuth, async (req, res) => {
  try {
    const query = String(req.query.q || "").replace(/[^0-9]/g, "");
    if (query.length < 3) return res.json({ success: true, data: [] });
    const exact = req.query.exact === "1";
    let builder = supabase
      .from("master_orders")
      .select("order_id_clean, order_id, customer_name, shopify_status, current_status")
      .order("order_id_clean", { ascending: true })
      .limit(10);
    builder = exact
      ? builder.eq("order_id_clean", query)
      : builder.ilike("order_id_clean", `${query}%`);
    const { data, error } = await builder;
    if (error) throw error;
    res.json({ success: true, data: data || [] });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// sanitizeAttachmentName strips path separators/control characters so the
// original filename can safely appear inside a Storage object key.
function sanitizeAttachmentName(name) {
  return String(name || "file").replace(/[/\\]/g, "_").slice(-150) || "file";
}

function chatUploadErrorMessage(err) {
  return err.code === "LIMIT_FILE_SIZE" ? "File is larger than the 10 MB limit" : err.message || "Upload failed";
}

// Shared by attachment messages and image tasks: both store the file under
// the conversation it was sent from and return the bucket-relative key.
async function uploadChatAttachment(conversationId, file) {
  const key = `${chatConversations.ATTACHMENT_KEY_PREFIX}/${conversationId}/${crypto.randomUUID()}-${sanitizeAttachmentName(file.originalname)}`;
  const { error } = await supabase.storage
    .from(chatConversations.ATTACHMENT_BUCKET)
    .upload(key, file.buffer, { contentType: file.mimetype });
  if (error) throw error;
  return key;
}

app.post("/api/chat/messages/attachment", requireAuth, (req, res) => {
  chatUpload.single("file")(req, res, async (uploadErr) => {
    if (uploadErr) {
      return res.status(400).json({ success: false, error: chatUploadErrorMessage(uploadErr) });
    }
    try {
      const { conversationId, caption } = req.body;
      if (!req.file) {
        return res.status(400).json({ success: false, error: "Only images, PDF, CSV and Excel files are allowed" });
      }
      if (!conversationId) {
        return res.status(400).json({ success: false, error: "Conversation is required" });
      }

      // Authorize before allocating a Storage object. Failed authorization
      // must not leave a public/orphaned upload behind.
      await chatConversations.requireMembership(conversationId, req.user.id);

      let key = null;
      try {
        key = await uploadChatAttachment(conversationId, req.file);
        const msg = await chatConversations.sendAttachmentMessage(req.user.id, conversationId, {
          caption,
          path: key,
          name: req.file.originalname,
          type: req.file.mimetype,
          size: req.file.size
        });
        const attachment_url = await chatConversations.attachmentSignedUrl(key);
        const payload = { ...msg, attachment_url };

        // Mirrors the existing /api/chat/messages route - the socket handler
        // renders message:new payloads directly without re-fetching the thread.
        emitToConversation(conversationId, "message:new", payload);
        res.json({ success: true, data: payload });
      } catch (err) {
        if (key) {
          await supabase.storage.from(chatConversations.ATTACHMENT_BUCKET).remove([key]).catch(() => {});
        }
        throw err;
      }
    } catch (err) {
      res.status(400).json({ success: false, error: err.message });
    }
  });
});

app.post("/api/chat/tasks", requireAuth, async (req, res) => {
  try {
    const { recipientId, body, conversationId, linkedOrderId } = req.body;
    if (conversationId) {
      await chatConversations.requireDirectConversation(conversationId, req.user.id, recipientId);
    }
    const task = await chatCore.assignTask(req.user.id, recipientId, body, conversationId || null, null, linkedOrderId || null);
    emitToUser(recipientId, "task:new", task);
    // A personal task has the same sender and recipient - emitting to both
    // rooms would deliver it to the same socket twice.
    if (recipientId !== req.user.id) {
      emitToUser(req.user.id, "task:new", task);
    }
    res.json({ success: true, data: task });
  } catch (err) {
    res.status(400).json({ success: false, error: err.message });
  }
});

// A file (image, PDF, CSV or Excel) assigned as a task from a 1:1 composer. REST-only for the same
// reason as /api/chat/messages/attachment (multipart doesn't fit socket.io),
// so it does the task:new fan-out itself, exactly like POST /api/chat/tasks.
app.post("/api/chat/tasks/attachment", requireAuth, (req, res) => {
  chatUpload.single("file")(req, res, async (uploadErr) => {
    if (uploadErr) {
      return res.status(400).json({ success: false, error: chatUploadErrorMessage(uploadErr) });
    }
    try {
      const { recipientId, conversationId, caption, linkedOrderId } = req.body;
      // Every allowed attachment type can be a task file; chatUpload's filter
      // has already rejected anything else (req.file is then missing).
      if (!req.file) {
        return res.status(400).json({ success: false, error: "Only images, PDF, CSV and Excel files can be assigned as tasks" });
      }
      if (!recipientId) {
        return res.status(400).json({ success: false, error: "Recipient is required" });
      }
      if (!conversationId) {
        return res.status(400).json({ success: false, error: "Conversation is required" });
      }
      // The file is stored under this conversation's prefix, so the sender has
      // to actually be in it before anything is written to Storage.
      await chatConversations.requireDirectConversation(conversationId, req.user.id, recipientId);

      let key = null;
      try {
        key = await uploadChatAttachment(conversationId, req.file);
        const task = await chatCore.assignTask(req.user.id, recipientId, caption, conversationId, {
          path: key,
          name: req.file.originalname,
          type: req.file.mimetype,
          size: req.file.size
        }, linkedOrderId || null);
        const payload = { ...task, attachment_url: await chatConversations.attachmentSignedUrl(key) };

        emitToUser(recipientId, "task:new", payload);
        if (recipientId !== req.user.id) {
          emitToUser(req.user.id, "task:new", payload);
        }
        res.json({ success: true, data: payload });
      } catch (err) {
        if (key) {
          await supabase.storage.from(chatConversations.ATTACHMENT_BUCKET).remove([key]).catch(() => {});
        }
        throw err;
      }
    } catch (err) {
      res.status(400).json({ success: false, error: err.message });
    }
  });
});

app.patch("/api/chat/tasks/:id/complete", requireAuth, async (req, res) => {
  try {
    const { id } = req.params;
    const completed = await chatCore.completeTask(id, req.user.id, req.body?.completionNote);
    emitToUser(completed.sender_id, "task:updated", completed);
    if (completed.recipient_id !== completed.sender_id) emitToUser(completed.recipient_id, "task:updated", completed);
    res.json({ success: true, data: completed });
  } catch (err) {
    res.status(400).json({ success: false, error: err.message });
  }
});

app.post("/api/chat/tasks/:id/acknowledge", requireAuth, async (req, res) => {
  try {
    const acknowledged = await chatCore.acknowledgeTask(req.params.id, req.user.id);
    emitToUser(acknowledged.sender_id, "task:updated", acknowledged);
    if (acknowledged.recipient_id !== acknowledged.sender_id) {
      emitToUser(acknowledged.recipient_id, "task:updated", acknowledged);
    }
    res.json({ success: true, data: acknowledged });
  } catch (err) {
    res.status(400).json({ success: false, error: err.message });
  }
});

app.get("/", sendFrontendFile("login.html"));

async function requirePageAuth(req, res, next) {
  try {
    const token = req.cookies?.[AUTH_COOKIE_NAME];
    if (!token) return res.redirect("/login.html");

    const decoded = jwt.verify(token, getJwtSecret());
    const employee = await loadEmployeeById(decoded.id);
    if (!employee) return res.redirect("/login.html");

    req.employeeRow = employee;
    req.user = safeUser(employee);
    if (req.user.userRole !== "ADMIN" && req.path.toLowerCase() !== "/influencer-followup.html" && hasPermission(req.user, "instagramCreatorViewAccess")) {
      return res.redirect("/influencer-followup.html");
    }
    return next();
  } catch {
    return res.redirect("/login.html");
  }
}

function firstAvailablePageFor(user) {
  if (user?.userRole !== "ADMIN" && hasPermission(user, "instagramCreatorViewAccess")) return "/influencer-followup.html";
  if (hasPermission(user, "ndrOfdRtoAccess")) return "/work.html";
  if (hasPermission(user, "opsWorkspaceAccess")) return "/ops-workspace.html";
  if (hasPermission(user, "codWorkspaceAccess")) return "/cod-confirmation.html";
  if (hasPermission(user, "abcWorkspaceAccess")) return "/abc-workspace.html";
  if (hasPermission(user, "csWorkspaceAccess")) return "/cs-workspace.html";
  if (hasPermission(user, "uploadPortalAccess")) return "/index.html";
  if (["codReportAccess", "abcReportAccess", "opsReportAccess", "ofdNdrRtoReportAccess", "teamPerformanceAccess"].some(key => hasPermission(user, key))) return "/report.html";
  if (hasPermission(user, "founderDashboardAccess")) return "/founder-dashboard.html";
  if (hasInstagramCreatorPageAccess(user)) return "/influencer-followup.html";
  return "/login.html?denied=1";
}
function requirePagePermission(key) {
  return (req, res, next) => hasPagePermission(req.user, key) ? next() : res.redirect(firstAvailablePageFor(req.user));
}
function hasInstagramCreatorPageAccess(user) {
  return user?.userRole === "ADMIN" || hasPermission(user, "instagramCreatorViewAccess");
}
function hasPagePermission(user, key) {
  if (key === "instagramCreatorPageAccess") return hasInstagramCreatorPageAccess(user);
  return hasPermission(user, key);
}
function requirePageFounderDashboardAccess(req, res, next) {
  if (!hasPermission(req.user, "founderDashboardAccess")) {
    return res.redirect("/report.html");
  }
  return next();
}

app.get("/login.html", sendFrontendFile("login.html"));

app.get("/index.html", requirePageAuth, sendFrontendFile("index.html"));

app.get("/work.html", requirePageAuth, requirePagePermission("ndrOfdRtoAccess"), sendFrontendFile("work.html"));

app.get("/ops-workspace.html", requirePageAuth, requirePagePermission("opsWorkspaceAccess"), sendFrontendFile("ops-workspace.html"));

app.get("/cod-confirmation.html", requirePageAuth, requirePagePermission("codWorkspaceAccess"), sendFrontendFile("cod-confirmation.html"));

app.get("/abc-workspace.html", requirePageAuth, requirePagePermission("abcWorkspaceAccess"), sendFrontendFile("abc-workspace.html"));

app.get("/cs-workspace.html", requirePageAuth, requirePagePermission("csWorkspaceAccess"), sendFrontendFile("cs-workspace.html"));

app.get("/report.html", requirePageAuth, sendFrontendFile("report.html"));

app.get("/influencer-followup.html", requirePageAuth, requirePagePermission("instagramCreatorPageAccess"), sendFrontendFile("influencer-followup.html"));

app.get("/founder-dashboard.html", requirePageAuth, requirePageFounderDashboardAccess, sendFounderDashboard);

app.get("/users.html", requirePageAuth, sendFrontendFile("users.html"));

// Case-insensitive filesystems or encoded paths must not bypass page auth in static serving.
const protectedPagePermissions = new Map([
  ["/index.html", "uploadPortalAccess"],
  ["/work.html", "ndrOfdRtoAccess"],
  ["/ops-workspace.html", "opsWorkspaceAccess"],
  ["/cod-confirmation.html", "codWorkspaceAccess"],
  ["/abc-workspace.html", "abcWorkspaceAccess"],
  ["/cs-workspace.html", "csWorkspaceAccess"],
  ["/report.html", null],
  ["/influencer-followup.html", "instagramCreatorPageAccess"],
  ["/founder-dashboard.html", "founderDashboardAccess"],
  ["/users.html", null]
]);
app.use((req, res, next) => {
  let pagePath;
  try {
    pagePath = path.posix.normalize(decodeURIComponent(req.path).replace(/\\/g, "/"));
  } catch {
    return res.sendStatus(400);
  }
  const normalizedPagePath = pagePath.toLowerCase();
  if (protectedPagePermissions.has(normalizedPagePath)) {
    return requirePageAuth(req, res, () => {
      const permission = protectedPagePermissions.get(normalizedPagePath);
      if (permission && !hasPagePermission(req.user, permission)) {
        return res.redirect(firstAvailablePageFor(req.user));
      }
      if (normalizedPagePath === "/founder-dashboard.html") return sendFounderDashboard(req, res);
      return next();
    });
  }
  return next();
});
app.use("/founder-ui/assets", express.static(path.join(FOUNDER_BUILD_DIR, "assets"), {
  index: false,
  etag: false,
  maxAge: 0,
  setHeaders(res) { res.setHeader("Cache-Control", "no-cache"); }
}));
app.use(express.static(FRONTEND_DIR, {
  index: false,
  etag: false,
  maxAge: 0,
  setHeaders(res, filePath) {
    const ext = path.extname(filePath).toLowerCase();
    if (ext === ".html" || ext === ".js" || ext === ".css") {
      res.setHeader("Cache-Control", "no-cache");
    }
  }
}));

const VALID_ROLES = ["ADMIN", "NON_ADMIN"];

function normalizeEmail(email) {
  return String(email || "").trim().toLowerCase();
}

function normalizeBoolean(value) {
  return value === true || value === "true" || value === "YES" || value === "1";
}

function employeeListRow(row) {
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
    employee_name: row.employee_name || "",
    email: row.email || "",
    designation: row.designation || "",
    user_role: normalizeUserRole(row.user_role),
    upload_portal_access: row.upload_portal_access === true,
    ndr_ofd_rto_access: row.ndr_ofd_rto_access === true,
    ops_workspace_access: row.ops_workspace_access === true,
    cod_workspace_access: row.cod_workspace_access === true,
    abc_workspace_access: row.abc_workspace_access === true,
    cs_workspace_access: row.cs_workspace_access === true,
    cod_report_access: row.cod_report_access === true,
    abc_report_access: row.abc_report_access === true,
    ops_report_access: row.ops_report_access === true,
    ofd_ndr_rto_report_access: row.ofd_ndr_rto_report_access === true,
    user_management_access: row.user_management_access === true,
    remark_delete_access: row.remark_delete_access === true,
    team_performance_access: row.team_performance_access === true,
    founder_dashboard_access: row.founder_dashboard_access === true,
    instagram_creator_access: creatorEditAccess,
    instagram_creator_view_access: creatorViewAccess || creatorEditAccess,
    instagram_creator_edit_access: creatorEditAccess,
    instagram_creator_decision_access: creatorStageAccess("instagram_creator_decision_access"),
    instagram_creator_approach_access: creatorStageAccess("instagram_creator_approach_access"),
    instagram_creator_negotiation_access: creatorStageAccess("instagram_creator_negotiation_access"),
    instagram_creator_execution_access: creatorStageAccess("instagram_creator_execution_access"),
    instagram_creator_payment_access: creatorStageAccess("instagram_creator_payment_access"),
    is_active: row.is_active === true,
    cod_report_tags: Array.isArray(row.cod_report_tags) ? row.cod_report_tags : [],
    abc_report_tags: Array.isArray(row.abc_report_tags) ? row.abc_report_tags : [],
    cod_c2p_tags: Array.isArray(row.cod_c2p_tags) ? row.cod_c2p_tags : [],
    cs_tags: Array.isArray(row.cs_tags) ? row.cs_tags : [],
    last_login_at: row.last_login_at || "",
    created_at: row.created_at || "",
    updated_at: row.updated_at || ""
  };
}

async function requireAuth(req, res, next) {
  try {
    const token = req.cookies?.[AUTH_COOKIE_NAME];
    if (!token) return res.status(401).json({ success: false, error: "Authentication required" });

    const decoded = jwt.verify(token, getJwtSecret());
    const employee = await loadEmployeeById(decoded.id);
    if (!employee) return res.status(401).json({ success: false, error: "Authentication required" });

    req.employeeRow = employee;
    req.user = safeUser(employee);
    next();
  } catch {
    res.status(401).json({ success: false, error: "Authentication required" });
  }
}

function hasPermission(user, key) { return !!user && user[key] === true; }
function requirePermission(key, message) {
  return (req, res, next) => {
    if (!hasPermission(req.user, key)) return res.status(403).json({ success: false, error: message });
    next();
  };
}
const requireNdrOfdRtoAccess = requirePermission("ndrOfdRtoAccess", "NDR/OFD/RTO workspace access required");
const requireOpsWorkspaceAccess = requirePermission("opsWorkspaceAccess", "OPS workspace access required");
const requireCodWorkspaceAccess = requirePermission("codWorkspaceAccess", "COD workspace access required");
const requireAbcWorkspaceAccess = requirePermission("abcWorkspaceAccess", "ABC workspace access required");
const requireCsWorkspaceAccess = requirePermission("csWorkspaceAccess", "CS workspace access required");
const requireCodReportAccess = requirePermission("codReportAccess", "COD report access required");
const requireAbcReportAccess = requirePermission("abcReportAccess", "ABC report access required");
const requireOpsReportAccess = requirePermission("opsReportAccess", "OPS report access required");
const requireOfdNdrRtoReportAccess = requirePermission("ofdNdrRtoReportAccess", "OFD/NDR/RTO report access required");

function requireUserManagementAccess(req, res, next) {
  if (!req.user?.userManagementAccess) return res.status(403).json({ success: false, error: "User management access required" });
  next();
}

function requireTeamPerformanceAccess(req, res, next) {
  if (!req.user?.teamPerformanceAccess) return res.status(403).json({ success: false, error: "Team Performance access required" });
  next();
}
const requireTeamPerformanceOrFounderAccess = (req, res, next) => {
  if (hasPermission(req.user, "teamPerformanceAccess") || hasPermission(req.user, "founderDashboardAccess")) return next();
  return res.status(403).json({ success: false, error: "Team Performance access required" });
};

function requireFounderDashboardAccess(req, res, next) {
  if (!req.user?.founderDashboardAccess) return res.status(403).json({ success: false, error: "Founder Dashboard access required" });
  next();
}

function requireAdminFounderDashboardAccess(req, res, next) {
  if (req.user?.userRole !== "ADMIN") {
    return res.status(403).json({ success: false, error: "Admin access required for the Instagram Founders Dashboard" });
  }
  next();
}

const requireUploadAccess = requirePermission("uploadPortalAccess", "Upload access required");
const requireRemarkDeleteAccess = requirePermission("remarkDeleteAccess", "Remark delete access required");
const requireAnyReportAccess = (req, res, next) => {
  if (["codReportAccess", "abcReportAccess", "opsReportAccess", "ofdNdrRtoReportAccess"].some(key => hasPermission(req.user, key))) return next();
  return res.status(403).json({ success: false, error: "Report access required" });
};

function requireAdmin(req, res, next) {
  if (req.user?.userRole !== "ADMIN") {
    return res.status(403).json({ success: false, error: "Admin access required" });
  }
  next();
}

// Deliberately a session cookie (no maxAge/expires): closing the browser ends
// the login. The JWT's own 12h `expiresIn` (handleLogin) is still the absolute
// cap for a browser that stays open. Note Chrome keeps session cookies across a
// restart when "Continue where you left off" or background mode is on.
function setAuthCookie(res, token) {
  res.cookie(AUTH_COOKIE_NAME, token, {
    httpOnly: true,
    sameSite: usesCrossOriginCookies() ? "none" : "lax",
    secure: process.env.NODE_ENV === "production"
  });
}

function clearAuthCookie(res) {
  res.clearCookie(AUTH_COOKIE_NAME, {
    httpOnly: true,
    sameSite: usesCrossOriginCookies() ? "none" : "lax",
    secure: process.env.NODE_ENV === "production"
  });
}

// Ensure the upload directory exists before multer tries to write to it.
// UPLOAD_DIR lets a host with a read-only filesystem point this somewhere writable.
// Failure to create it must not crash module load - CSV upload is one route, not the
// whole app.
// multer's DiskStorage runs its own mkdirSync on `dest`, so the directory must actually
// exist by the time multer() is called - catching our own mkdir is not enough. Fall back
// to the OS temp dir when the configured path cannot be created.
let uploadDir = process.env.UPLOAD_DIR || path.join(__dirname, "csv", "uploads");
try {
  fs.mkdirSync(uploadDir, { recursive: true });
} catch (err) {
  const fallbackDir = path.join(require("os").tmpdir(), "glasafe-uploads");
  console.error(
    "[startup] Could not create upload directory", uploadDir, "-", err.message,
    "- falling back to", fallbackDir
  );
  uploadDir = fallbackDir;
  fs.mkdirSync(uploadDir, { recursive: true });
}

const upload = multer({
  dest: uploadDir
});

// Chat attachments go straight to Supabase Storage, never to local disk -
// Render's filesystem is ephemeral, so memory storage (not the disk-backed
// `upload` above) is what makes the file survive a redeploy/restart.
// Allowed types (images, PDF, CSV, Excel) live in chatConversations.js. The
// filter also normalises file.mimetype - multer keeps this same object as
// req.file - so a CSV/Excel file the browser sent as octet-stream is stored in
// Storage under its real type.
const chatUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 10 * 1024 * 1024 },
  fileFilter: (_req, file, cb) => {
    const type = chatConversations.chatAttachmentType(file.mimetype, file.originalname);
    if (type) file.mimetype = type;
    cb(null, !!type);
  }
});

app.get("/health", (_req, res) => {
  res.json({ success: true, status: "ok" });
});

function runNodeScript(scriptPath, args = []) {
  return runNodeScriptDetailed(scriptPath, args).then(result => result.stdout);
}

function runNodeScriptDetailed(scriptPath, args = []) {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [scriptPath, ...args], {
      shell: false,
      cwd: __dirname
    });

    let output = "";
    let error = "";

    child.stdout.on("data", data => {
      const text = data.toString();
      output += text;
      console.log(text);
    });

    child.stderr.on("data", data => {
      const text = data.toString();
      error += text;
      console.error(text);
    });

    child.on("close", code => {
      if (code === 0) {
        resolve({
          stdout: output,
          stderr: error,
          combined: [output, error].filter(Boolean).join("\n"),
          code
        });
      } else {
        const failure = new Error(error || output || `Script failed with code ${code}`);
        failure.stdout = output;
        failure.stderr = error;
        failure.combined = [output, error].filter(Boolean).join("\n");
        failure.code = code;
        reject(failure);
      }
    });
  });
}

function startNodeScript(scriptPath, args = [], { scope = "script" } = {}) {
  const child = spawn(process.execPath, [scriptPath, ...args], {
    shell: false,
    cwd: __dirname,
    detached: false,
    stdio: ["ignore", "pipe", "pipe"]
  });

  child.stdout.on("data", data => {
    console.log(`[${scope}] ${data.toString().trimEnd()}`);
  });

  child.stderr.on("data", data => {
    console.error(`[${scope}] ${data.toString().trimEnd()}`);
  });

  return child;
}

function requireCronAuth(req, res, next) {
  const expected = String(process.env.CRON_SECRET || "").trim();
  const header = String(req.headers.authorization || "").trim();

  if (!expected) {
    return res.status(500).json({ success: false, error: "CRON_SECRET missing" });
  }

  if (header !== `Bearer ${expected}`) {
    return res.status(401).json({ success: false, error: "Unauthorized" });
  }

  return next();
}

let activeShopifyCustomerSync = null;
let activeShopifyOrderSync = null;
let activeUniwareIncrementalSync = null;

const abcOrdersCache = new Map();
const abcOrdersInFlight = new Map();
let abcRpcInFlightCount = 0;
const ABC_LOG_MAX_PER_MINUTE = Math.max(Number(process.env.ABC_LOG_MAX_PER_MINUTE || 120), 10);
const abcLogState = { windowStartedAt: 0, count: 0, suppressed: false };

function logAbcEvent(event) {
  const now = Date.now();
  if (now - abcLogState.windowStartedAt >= 60000) {
    abcLogState.windowStartedAt = now;
    abcLogState.count = 0;
    abcLogState.suppressed = false;
  }
  if (abcLogState.count >= ABC_LOG_MAX_PER_MINUTE) {
    if (!abcLogState.suppressed) {
      abcLogState.suppressed = true;
      console.log(JSON.stringify({
        event: "abc_logging_suppressed",
        timestamp: new Date().toISOString(),
        window_seconds: 60,
        limit: ABC_LOG_MAX_PER_MINUTE
      }));
    }
    return;
  }
  abcLogState.count += 1;
  console.log(JSON.stringify(event));
}

function summarizeAbcRpcParams(params) {
  const search = String(params?.p_search || "");
  const workedByName = String(params?.p_worked_by_name || "");
  return {
    page: Number(params?.p_page || 1),
    page_size: Number(params?.p_page_size || 50),
    date_mode: params?.p_date_mode || "LEAD",
    date_from: params?.p_date_from || null,
    date_to: params?.p_date_to || null,
    status: params?.p_status || "ALL",
    remark: params?.p_remark || "ALL",
    worked_by_selected: Boolean(params?.p_worked_by_user_id || workedByName),
    worked_by_name_hash: workedByName
      ? crypto.createHash("sha256").update(workedByName).digest("hex").slice(0, 12)
      : null,
    sort_dir: params?.p_sort_dir || "asc",
    search_present: Boolean(search),
    search_length: search.length,
    search_hash: search ? crypto.createHash("sha256").update(search).digest("hex").slice(0, 12) : null
  };
}

const COD_ORDERS_CACHE_TTL_MS = Math.max(Number(process.env.COD_ORDERS_CACHE_TTL_MS || 10000), 1000);
const COD_ORDERS_CACHE_MAX_ENTRIES = Math.max(Number(process.env.COD_ORDERS_CACHE_MAX_ENTRIES || 100), 10);
const codOrdersCache = new Map();
const codOrdersInFlight = new Map();
let codRpcInFlightCount = 0;
const COD_LOG_MAX_PER_MINUTE = Math.max(Number(process.env.COD_LOG_MAX_PER_MINUTE || 120), 10);
const codLogState = { windowStartedAt: 0, count: 0, suppressed: false };

function logCodEvent(event) {
  const now = Date.now();
  if (now - codLogState.windowStartedAt >= 60000) {
    codLogState.windowStartedAt = now;
    codLogState.count = 0;
    codLogState.suppressed = false;
  }
  if (codLogState.count >= COD_LOG_MAX_PER_MINUTE) {
    if (!codLogState.suppressed) {
      codLogState.suppressed = true;
      console.log(JSON.stringify({
        event: "cod_logging_suppressed",
        timestamp: new Date().toISOString(),
        window_seconds: 60,
        limit: COD_LOG_MAX_PER_MINUTE
      }));
    }
    return;
  }
  codLogState.count += 1;
  console.log(JSON.stringify(event));
}

function summarizeCodRpcParams(params) {
  const search = String(params?.p_search || "");
  return {
    page: Number(params?.p_page || 1),
    page_size: Number(params?.p_page_size || 50),
    date_from: params?.p_date_from || null,
    date_to: params?.p_date_to || null,
    payment_filter: params?.p_payment_filter || "ALL",
    fulfillment_filter: params?.p_fulfillment_filter || "ALL",
    active_filter: params?.p_active_filter || "ALL",
    remark: params?.p_remark || "ALL",
    view: params?.p_view || "CONFIRMATION",
    confirm_status: params?.p_confirm_status || "ALL",
    role: params?.p_current_user_role || null,
    sort_dir: params?.p_sort_dir || "asc",
    search_present: Boolean(search),
    search_length: search.length,
    search_hash: search ? crypto.createHash("sha256").update(search).digest("hex").slice(0, 12) : null
  };
}

const reportFactsRefreshState = {
  timer: null,
  inFlight: false,
  fullRefresh: false,
  orderIds: new Set(),
  fromDate: null,
  toDate: null,
  reason: ""
};

async function handleLogin(req, res) {
  let stage = "start";
  try {
    stage = "validate_dependencies";
    assertAuthDependencies();
    const email = normalizeEmail(req.body.email);
    const password = String(req.body.password || "");

    stage = "load_employee";
    const { data: employee, error } = await supabase
      .from("employee_users")
      .select("*")
      .eq("email", email)
      .maybeSingle();

    if (error) {
      throw error;
    }

    if (!employee || employee.is_active !== true) {
      throw new Error("Invalid email or password");
    }

    stage = "verify_password";
    const validPassword = await bcrypt.compare(password, employee.password_hash || "");
    if (!validPassword) {
      throw new Error("Invalid email or password");
    }

    stage = "sign_jwt";
    const token = jwt.sign({ id: employee.id }, getJwtSecret(), { expiresIn: "12h" });
    setAuthCookie(res, token);

    stage = "update_last_login";
    const { data: updatedEmployee, error: updateError } = await supabase
      .from("employee_users")
      .update({ last_login_at: new Date().toISOString(), updated_at: new Date().toISOString() })
      .eq("id", employee.id)
      .select("*")
      .single();

    if (updateError) throw updateError;

    stage = "success";
    res.json({ success: true, user: safeUser(updatedEmployee) });
  } catch (err) {
    clearAuthCookie(res);
    logServerError("login", err, {
      stage,
      email: normalizeEmail(req.body?.email),
      frontendDir: FRONTEND_DIR,
      frontendDirExists: fs.existsSync(FRONTEND_DIR)
    });

    if (String(err?.message || "") === "Invalid email or password") {
      return res.status(401).json({ success: false, error: "Invalid email or password" });
    }

    if (isOperationalAuthError(err)) {
      return res.status(500).json({ success: false, error: err.message });
    }

    return res.status(500).json({ success: false, error: "Login failed due to a server error" });
  }
}

app.post("/api/login", handleLogin);
app.post("/api/auth/login", handleLogin);

app.get("/api/auth/me", requireAuth, (req, res) => {
  res.json({ success: true, user: req.user });
});

app.post("/api/auth/logout", (req, res) => {
  clearAuthCookie(res);
  res.json({ success: true });
});

app.get("/api/admin/employees", requireAuth, requireUserManagementAccess, async (req, res) => {
  try {
    const { data, error } = await supabase
      .from("employee_users")
      .select(EMPLOYEE_SELECT_COLUMNS)
      .order("created_at", { ascending: false });

    if (error) throw error;
    res.json({ success: true, data: (data || []).map(employeeListRow) });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

function validateEmployeePayload(body, { requirePassword = false } = {}) {
  const employee_name = String(body.employee_name || "").trim();
  const email = normalizeEmail(body.email);
  const designation = String(body.designation || "").trim();
  const requestedRole = String(body.user_role || "").trim().toUpperCase();
  // Accept legacy values during rollout, but persist only the two canonical roles.
  const acceptedRoles = [...VALID_ROLES, "CS", "OPS"];
  const user_role = normalizeUserRole(normalizeAllowed(requestedRole, acceptedRoles, ""));
  const cod_report_tags = parseReportTags(body.cod_report_tags);
  const abc_report_tags = parseReportTags(body.abc_report_tags);
  const cod_c2p_tags = parseReportTags(body.cod_c2p_tags);
  const cs_tags = parseReportTags(body.cs_tags);
  const creatorEditAccess = normalizeBoolean(body.instagram_creator_edit_access) || normalizeBoolean(body.instagram_creator_access);
  const hasCreatorStagePayload = [
    "instagram_creator_decision_access",
    "instagram_creator_approach_access",
    "instagram_creator_negotiation_access",
    "instagram_creator_execution_access",
    "instagram_creator_payment_access"
  ].some(column => Object.hasOwn(body, column));
  const creatorStageAccess = (column) => hasCreatorStagePayload
    ? normalizeBoolean(body[column])
    : creatorEditAccess;

  if (!employee_name) throw new Error("Employee name is required");
  if (!email || !email.includes("@")) throw new Error("Valid email is required");
  if (!requestedRole || !acceptedRoles.includes(requestedRole)) throw new Error("Invalid user role");

  if (requirePassword && String(body.password || "").length < 8) {
    throw new Error("Password must be at least 8 characters");
  }

  return {
    employee_name,
    email,
    designation,
    user_role,
    upload_portal_access: normalizeBoolean(body.upload_portal_access),
    ndr_ofd_rto_access: normalizeBoolean(body.ndr_ofd_rto_access),
    ops_workspace_access: normalizeBoolean(body.ops_workspace_access),
    cod_workspace_access: normalizeBoolean(body.cod_workspace_access),
    abc_workspace_access: normalizeBoolean(body.abc_workspace_access),
    cs_workspace_access: normalizeBoolean(body.cs_workspace_access),
    cod_report_access: normalizeBoolean(body.cod_report_access),
    abc_report_access: normalizeBoolean(body.abc_report_access),
    ops_report_access: normalizeBoolean(body.ops_report_access),
    ofd_ndr_rto_report_access: normalizeBoolean(body.ofd_ndr_rto_report_access),
    user_management_access: normalizeBoolean(body.user_management_access),
    remark_delete_access: normalizeBoolean(body.remark_delete_access),
    team_performance_access: normalizeBoolean(body.team_performance_access),
    founder_dashboard_access: normalizeBoolean(body.founder_dashboard_access),
    instagram_creator_view_access: normalizeBoolean(body.instagram_creator_view_access) || normalizeBoolean(body.instagram_creator_edit_access) || normalizeBoolean(body.instagram_creator_access),
    instagram_creator_edit_access: creatorEditAccess,
    // Keep the legacy field synchronized while older clients are still in use.
    instagram_creator_access: creatorEditAccess,
    instagram_creator_decision_access: creatorStageAccess("instagram_creator_decision_access"),
    instagram_creator_approach_access: creatorStageAccess("instagram_creator_approach_access"),
    instagram_creator_negotiation_access: creatorStageAccess("instagram_creator_negotiation_access"),
    instagram_creator_execution_access: creatorStageAccess("instagram_creator_execution_access"),
    instagram_creator_payment_access: creatorStageAccess("instagram_creator_payment_access"),
    is_active: body.is_active === undefined ? true : normalizeBoolean(body.is_active),
    cod_report_tags,
    abc_report_tags,
    cod_c2p_tags,
    cs_tags,
    updated_at: new Date().toISOString()
  };
}

app.post("/api/admin/employees", requireAuth, requireUserManagementAccess, async (req, res) => {
  const startedAt = Date.now();
  try {
    const payload = validateEmployeePayload(req.body, { requirePassword: true });
    const password_hash = await bcrypt.hash(String(req.body.password), 12);

    const { data: existing } = await supabase
      .from("employee_users")
      .select("id")
      .eq("email", payload.email)
      .maybeSingle();

    if (existing) throw new Error("Email already exists");

    const { data, error } = await supabase
      .from("employee_users")
      .insert({ ...payload, password_hash })
      .select(EMPLOYEE_SELECT_COLUMNS)
      .single();

    if (error) throw error;
    scheduleReportFactsRefresh("employee-create");
    perfLog("user-management", "employee-create", startedAt, { success: true });
    res.json({ success: true, data: employeeListRow(data) });
  } catch (err) {
    logServerError("user-management/employee-create", err);
    perfLog("user-management", "employee-create", startedAt, { success: false, code: err?.code || "" });
    res.status(400).json({ success: false, error: err.message });
  }
});

app.patch("/api/admin/employees/:id", requireAuth, requireUserManagementAccess, async (req, res) => {
  const startedAt = Date.now();
  try {
    const payload = validateEmployeePayload(req.body);
    const { data: existing } = await supabase
      .from("employee_users")
      .select("id")
      .eq("email", payload.email)
      .neq("id", req.params.id)
      .maybeSingle();

    if (existing) throw new Error("Email already exists");

    const { data, error } = await supabase
      .from("employee_users")
      .update(payload)
      .eq("id", req.params.id)
      .select(EMPLOYEE_SELECT_COLUMNS)
      .single();

    if (error) throw error;
    scheduleReportFactsRefresh("employee-update");
    perfLog("user-management", "employee-update", startedAt, { success: true });
    res.json({ success: true, data: employeeListRow(data) });
  } catch (err) {
    logServerError("user-management/employee-update", err);
    perfLog("user-management", "employee-update", startedAt, { success: false, code: err?.code || "" });
    res.status(400).json({ success: false, error: err.message });
  }
});

app.post("/api/admin/employees/:id/reset-password", requireAuth, requireUserManagementAccess, async (req, res) => {
  try {
    const newPassword = String(req.body.newPassword || "");
    if (newPassword.length < 8) throw new Error("Password must be at least 8 characters");

    const password_hash = await bcrypt.hash(newPassword, 12);
    const { error } = await supabase
      .from("employee_users")
      .update({ password_hash, updated_at: new Date().toISOString() })
      .eq("id", req.params.id);

    if (error) throw error;
    res.json({ success: true });
  } catch (err) {
    res.status(400).json({ success: false, error: err.message });
  }
});

app.post("/api/admin/employees/:id/toggle-active", requireAuth, requireUserManagementAccess, async (req, res) => {
  const startedAt = Date.now();
  try {
    if (String(req.params.id) === String(req.user.id)) {
      throw new Error("You cannot deactivate your own account");
    }

    const is_active = normalizeBoolean(req.body.is_active);
    const { data, error } = await supabase
      .from("employee_users")
      .update({ is_active, updated_at: new Date().toISOString() })
      .eq("id", req.params.id)
      .select(EMPLOYEE_SELECT_COLUMNS)
      .single();

    if (error) throw error;
    scheduleReportFactsRefresh("employee-toggle-active");
    perfLog("user-management", "employee-toggle-active", startedAt, { success: true });
    res.json({ success: true, data: employeeListRow(data) });
  } catch (err) {
    logServerError("user-management/employee-toggle-active", err);
    perfLog("user-management", "employee-toggle-active", startedAt, { success: false, code: err?.code || "" });
    res.status(400).json({ success: false, error: err.message });
  }
});

/* =========================
   OLD UPLOAD LOGIC - SAME
========================= */

// Derive each source's latest successful import directly from its data table.
app.get("/api/sync-status", requireAuth, requireUploadAccess, async (_req, res) => {
  try {
    const statuses = await loadSyncStatuses(
      supabase,
      (error, context) => logServerError("sync-status", error, context)
    );

    res.json({ success: true, statuses });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

app.get("/api/shadowfax/unmapped-statuses", requireAuth, requireUploadAccess, async (_req, res) => {
  try {
    const { data, error } = await supabase
      .from("shadowfax_status_observations")
      .select("raw_status, raw_order_status, raw_subcategory, raw_category, first_seen_at, last_seen_at, observation_count, sample_client_order_id, sample_awb")
      .order("observation_count", { ascending: false });
    if (error) throw error;
    const statuses = (data || []).filter(row => getUnmappedShadowfaxStatus({
      status: row.raw_status,
      orderStatus: row.raw_order_status,
      subcategory: row.raw_subcategory,
      category: row.raw_category
    }));
    res.json({ success: true, statuses });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

app.post("/api/upload", requireAuth, requireUploadAccess, upload.single("csvFile"), async (req, res) => {
  try {
    const uploadType = req.body.uploadType;
    const uploadedFilePath = req.file.path;
    const historicalImport = String(req.body?.historicalImport || "").trim().toLowerCase() === "true";

    if (!uploadType) {
      throw new Error("Upload type missing");
    }

    const scriptPath = path.join(__dirname, "scripts", "sync.js");

    const scriptArgs = [
      uploadType,
      uploadedFilePath
    ];
    if (historicalImport && ["DELHIVERY_SHIPMENT", "SHADOWFAX_SHIPMENT", "SHIPROCKET_SHIPMENT"].includes(uploadType)) {
      scriptArgs.push("--historical-import");
    }

    const result = await runNodeScriptDetailed(scriptPath, scriptArgs);
    const explicitSyncCount = extractNumericMarker(result.stdout, "SYNC_COUNT_JSON:");
    const summary = buildSyncSummary(uploadType, result.combined);
    if (explicitSyncCount !== null) {
      summary.syncCount = explicitSyncCount;
      summary.syncCompleted = true;
      summary.syncFailed = false;
    }

    if (uploadType === "ABC") clearAbcOrdersCache();
    clearCodOrdersCache();
    clearAbcOrdersCache();
    clearReportCache();

    res.json({
      success: true,
      uploadType,
      historicalImport,
      message: "CSV upload completed",
      output: String(result.stdout || "").slice(0, 12000),
      importedRows: summary.syncCount,
      summary
    });

  } catch (err) {
    res.status(500).json({
      success: false,
      error: err.message,
      summary: buildSyncSummary(String(req.body?.uploadType || ""), err.combined || err.message)
    });
  }
});

function isValidShopifyBackfillDate(value) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value || "")) return false;
  const parsed = new Date(`${value}T00:00:00.000Z`);
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().startsWith(value);
}

function getShopifyBackfillConfig(body) {
  const backfillMode = String(body?.backfillMode || "days").trim();
  const backfillStart = String(body?.backfillStart || "").trim();
  const backfillEnd = String(body?.backfillEnd || "").trim();
  if (backfillMode === "custom") {
    if (!isValidShopifyBackfillDate(backfillStart)) {
      throw new Error("Custom Shopify backfill requires a valid start date in YYYY-MM-DD format");
    }
    if (!isValidShopifyBackfillDate(backfillEnd)) {
      throw new Error("Custom Shopify backfill requires a valid end date in YYYY-MM-DD format");
    }
    if (backfillEnd < backfillStart) {
      throw new Error("Custom Shopify backfill end date must be on or after the start date");
    }
    return { backfillMode: "custom", backfillStart, backfillEnd };
  }

  const days = Number(body?.backfillDays || 15);
  return { backfillMode: "days", backfillDays: [1, 2, 5].includes(days) ? days : 1 };
}

app.post("/api/sync-shopify", requireAuth, requireUploadAccess, async (req, res) => {
  if (activeShopifyOrderSync) {
    return res.status(409).json({
      success: false,
      error: "Shopify order sync already running",
      pid: activeShopifyOrderSync.pid,
      startedAt: activeShopifyOrderSync.startedAt
    });
  }

  let backfill;
  try {
    backfill = getShopifyBackfillConfig(req.body);
    const scriptPath = path.join(__dirname, "scripts", "fetch-shopify.js");
    const args = backfill.backfillMode === "custom"
      ? [`--mode=custom`, `--start=${backfill.backfillStart}`, `--end=${backfill.backfillEnd}`]
      : [`--days=${backfill.backfillDays}`];
    const child = startNodeScript(scriptPath, args, { scope: "SHOPIFY_SYNC" });
    activeShopifyOrderSync = {
      pid: child.pid,
      startedAt: new Date().toISOString(),
      args
    };

    const result = await new Promise((resolve, reject) => {
      let output = "";
      let error = "";

      child.stdout.on("data", data => {
        const text = data.toString();
        output += text;
        console.log(text);
      });

      child.stderr.on("data", data => {
        const text = data.toString();
        error += text;
        console.error(text);
      });

      child.on("close", code => {
        activeShopifyOrderSync = null;
        if (code === 0) {
          resolve({
            stdout: output,
            stderr: error,
            combined: [output, error].filter(Boolean).join("\n"),
            code
          });
          return;
        }

        const failure = new Error(error || output || `Script failed with code ${code}`);
        failure.stdout = output;
        failure.stderr = error;
        failure.combined = [output, error].filter(Boolean).join("\n");
        failure.code = code;
        reject(failure);
      });

      child.on("error", err => {
        activeShopifyOrderSync = null;
        reject(err);
      });
    });

    clearCodOrdersCache();
    clearAbcOrdersCache();
    clearReportCache();

    res.json({
      success: true,
      message: "Shopify sync completed",
      output: result.stdout,
      summary: {
        ...buildSyncSummary("SHOPIFY_SYNC", result.combined),
        ...backfill
      }
    });

  } catch (err) {
    const rawOutput = err.combined || err.stdout || err.message;
    const summary = {
      ...buildSyncSummary("SHOPIFY_SYNC", rawOutput),
      ...backfill
    };

    if (summary.processingFailed) {
      clearCodOrdersCache();
      clearAbcOrdersCache();
      clearReportCache();
      return res.json({
        success: true,
        warning: true,
        error: err.message,
        message: "Shopify orders were imported, but downstream processing failed.",
        summary
      });
    }

    res.status(500).json({
      success: false,
      error: err.message,
      summary
    });
  }
});

app.post("/api/internal/sync-shopify-customers", requireCronAuth, async (req, res) => {
  if (activeShopifyCustomerSync) {
    return res.status(409).json({
      success: false,
      error: "Shopify customer sync already running",
      pid: activeShopifyCustomerSync.pid,
      startedAt: activeShopifyCustomerSync.startedAt
    });
  }

  try {
    const scriptPath = path.join(__dirname, "scripts", "fetch-shopify-customers.js");
    const mode = String(req.body?.mode || "all").trim().toLowerCase();
    const args = [];

    if (mode === "custom") {
      const start = String(req.body?.start || "").trim();
      const end = String(req.body?.end || "").trim();
      if (!isValidShopifyBackfillDate(start) || !isValidShopifyBackfillDate(end) || end < start) {
        throw new Error("Custom customer sync requires valid YYYY-MM-DD start/end dates");
      }
      args.push("--mode=custom", `--start=${start}`, `--end=${end}`);
    } else if (mode === "days") {
      const days = Number(req.body?.days || 1);
      args.push(`--days=${days}`);
    } else {
      args.push("--mode=all");
    }

    const child = startNodeScript(scriptPath, args, { scope: "SHOPIFY_CUSTOMERS_SYNC" });
    activeShopifyCustomerSync = {
      pid: child.pid,
      startedAt: new Date().toISOString(),
      args
    };

    child.on("close", () => {
      activeShopifyCustomerSync = null;
    });

    child.on("error", () => {
      activeShopifyCustomerSync = null;
    });

    return res.status(202).json({
      success: true,
      message: "Shopify customer sync started",
      pid: child.pid,
      args
    });
  } catch (err) {
    return res.status(500).json({
      success: false,
      error: err.message || String(err)
    });
  }
});

async function startUniwareSync(req, res) {
  if (activeUniwareIncrementalSync) {
    return res.status(409).json({ success: false, error: "Uniware sync already running", pid: activeUniwareIncrementalSync.pid, startedAt: activeUniwareIncrementalSync.startedAt });
  }
  try {
    const { findStaleOrActiveRun } = require("./uniware/orders/syncRunTracking");
    const activeRun = await findStaleOrActiveRun({ staleThresholdMinutes: 20 });
    if (activeRun) return res.status(409).json({ success: false, error: "A recent Uniware sync run is already active", runId: activeRun.id, startedAt: activeRun.started_at });
    const scriptPath = path.join(__dirname, "scripts", "fetch-uniware-orders.js");
    const orderCode = String(req.body?.orderCode || "").trim();
    const args = orderCode ? [`--single-order=${orderCode}`] : [];
    const child = startNodeScript(scriptPath, args, { scope: "UNIWARE_SYNC" });
    activeUniwareIncrementalSync = { pid: child.pid, startedAt: new Date().toISOString(), args };
    child.on("close", () => { activeUniwareIncrementalSync = null; });
    child.on("error", () => { activeUniwareIncrementalSync = null; });
    return res.status(202).json({ success: true, message: orderCode ? "Uniware single-order sync started" : "Uniware incremental sync started", pid: child.pid, args });
  } catch (err) {
    return res.status(500).json({ success: false, error: err.message || String(err) });
  }
}

app.post("/api/internal/sync-uniware", requireCronAuth, startUniwareSync);
app.post("/api/sync-uniware", requireAuth, requireUploadAccess, startUniwareSync);

/* =========================
   WORKSPACE APIs
========================= */

function mapOrder(row) {
  const transitionTags = Array.isArray(row.transition_tags)
    ? row.transition_tags
    : [];
  const csRemarkAt = parseDbTimestamp(row.cs_updated_at);
  const opsRemarkAt = parseDbTimestamp(row.ops_updated_at);
  const lastRemarkAt = [csRemarkAt, opsRemarkAt].filter(Boolean).sort((a, b) => b - a)[0] || null;
  const lastRemarkSource = lastRemarkAt && opsRemarkAt && csRemarkAt
    ? (opsRemarkAt >= csRemarkAt ? "OPS" : "CS")
    : opsRemarkAt
      ? "OPS"
      : csRemarkAt
        ? "CS"
        : "";
  const lastRemarkText = lastRemarkSource === "OPS"
    ? (row.ops_remarks || row.ops_notes || "")
    : (row.cs_remarks || row.cs_notes || "");

  return {
    order: row.order_id_clean || row.order_id || "",
    order_id_clean: row.order_id_clean || "",
    order_id: row.order_id || "",
    orderDate: row.order_date || "",
    pickupDate: row.pickup_date || "",
    transitDays: row.transit_days ?? null,

    name: row.customer_name || "",
    phone: row.phone || "",
    payment: row.payment_method || "",
    city: row.city || "",
    state: row.state || "",
    pincode: row.pincode || "",
    order_total: row.order_total || "",

    courier: row.courier_service || "",
    awb: row.awb || "",
    tracking_link: row.tracking_link || "",

    status: row.current_status || "",
    shopify_status: row.shopify_status || "",
    assignedToUserId: row.assigned_to_user_id || "",
    assignedToName: row.assigned_to_name || "",
    assignedToMe: Boolean(row.assigned_to_user_id),
    attemptCount: row.attempt_count ?? 0,
    dispatchCount: row.dispatch_count ?? 0,
    ndrDisplayLabel: row.ndr_display_label || "",
    showOfdTag: row.show_ofd_tag === true,
    isActionTakenNdr: row.is_action_taken_ndr === true,

    csAgent: row.cs_agent || "",
    csRemarks: row.cs_remarks || "",
    csNote: row.cs_notes || "",
    csUpdatedAt: row.cs_updated_at || "",

    opsAgent: row.ops_agent || "",
    opsRemarks: row.ops_remarks || "",
    opsNote: row.ops_notes || "",
    opsUpdatedAt: row.ops_updated_at || "",
    punchRemarks: row.punch_remarks || "",
    quickDispatchRemarks: row.quick_dispatch_remarks || "",
    lastRemark: String(lastRemarkText || "").trim(),
    lastRemarkBy: lastRemarkSource,
    lastRemarkAt: lastRemarkAt ? lastRemarkAt.toISOString() : "",

    rtoRedispatchDate: row.rto_redispatch_date || "",
    rtoManualDispatchDate: row.rto_manual_dispatch_date || "",
    rtoCourierPartner: row.rto_courier_partner || "",
    rtoAwb: row.rto_awb || "",

    lastActionBy: row.last_action_by || "",
    lastActionAt: row.last_action_at || "",
    doneToday: row.done_today === true,
    hadPreviousNdr: row.had_previous_ndr === true || row.hadPreviousNdr === true,
    transitionTags,
    ndrToRto: transitionTags.includes("NDR_TO_RTO") || row.ndrToRto === true
  };
}

function mapCsWorkspaceOrder(row) {
  const summary = getCsActionSummary(row);
  return {
    id: row.id,
    order_id_clean: row.order_id_clean || "",
    order_id: row.order_id || "",
    order_date: row.order_date || "",
    customer_name: row.customer_name || "",
    phone: row.phone || "",
    payment_method: row.payment_method || "",
    city: row.city || "",
    state: row.state || "",
    pincode: row.pincode || "",
    order_total: row.order_total || "",
    shopify_status: row.shopify_status || "",
    current_status: row.current_status || "",
    awb: row.awb || "",
    courier_service: row.courier_service || "",
    tracking_link: row.tracking_link || "",
    customer_id: row.customer_id ?? null,
    store_credit: row.store_credit ?? null,
    cs_assigned_to_user_id: row.cs_assigned_to_user_id || "",
    cs_assigned_to_name: row.cs_assigned_to_name || "",
    cs_assigned_at: row.cs_assigned_at || "",
    cs_lead_replacement_by: row.cs_lead_replacement_by || "",
    cs_lead_replacement_by_user_id: row.cs_lead_replacement_by_user_id || "",
    cs_lead_replacement_at: row.cs_lead_replacement_at || "",
    cs_lead_replacement_order_id: row.cs_lead_replacement_order_id || "",
    cs_lead_replacement_notes: row.cs_lead_replacement_notes || "",
    cs_warehouse_debit_note_by: row.cs_warehouse_debit_note_by || "",
    cs_warehouse_debit_note_by_user_id: row.cs_warehouse_debit_note_by_user_id || "",
    cs_warehouse_debit_note_at: row.cs_warehouse_debit_note_at || "",
    cs_warehouse_debit_note_amount: row.cs_warehouse_debit_note_amount ?? null,
    cs_warehouse_debit_note_notes: row.cs_warehouse_debit_note_notes || "",
    cs_store_credit_issued_by: row.cs_store_credit_issued_by || "",
    cs_store_credit_issued_by_user_id: row.cs_store_credit_issued_by_user_id || "",
    cs_store_credit_issued_at: row.cs_store_credit_issued_at || "",
    cs_store_credit_issued_amount: row.cs_store_credit_issued_amount ?? null,
    cs_store_credit_issued_notes: row.cs_store_credit_issued_notes || "",
    cs_store_credit_issued_approved_by: row.cs_store_credit_issued_approved_by || "",
    cs_refund_issued_by: row.cs_refund_issued_by || "",
    cs_refund_issued_by_user_id: row.cs_refund_issued_by_user_id || "",
    cs_refund_issued_at: row.cs_refund_issued_at || "",
    cs_refund_issued_amount: row.cs_refund_issued_amount ?? null,
    cs_refund_issued_notes: row.cs_refund_issued_notes || "",
    cs_refund_issued_approved_by: row.cs_refund_issued_approved_by || "",
    cs_latest_action_type: summary.latestActionType || "",
    cs_latest_action_label: summary.latestActionLabel || "",
    cs_latest_action_by: summary.latestActionBy || "",
    cs_latest_action_at: summary.latestActionAt || "",
    cs_latest_action_summary: summary.latestActionSummary || "",
    cs_worked: summary.latestActionType !== ""
  };
}

function normalizeAllowed(value, allowedValues, fallback) {
  const normalized = String(value || fallback).trim().toUpperCase();
  return allowedValues.includes(normalized) ? normalized : fallback;
}

function parseReportTags(value) {
  const rawTags = Array.isArray(value)
    ? value
    : String(value || "")
      .split(",")
      .map(tag => tag.trim());
  const tags = [];
  for (const item of rawTags) {
    const tag = String(item || "").trim();
    if (!tag) continue;
    if (!tags.some(existing => existing.toLowerCase() === tag.toLowerCase())) {
      tags.push(tag);
    }
    if (tags.length > 5) {
      throw new Error("Each agent can have at most 5 report tags");
    }
  }
  return tags.length ? tags : null;
}

// Order listing sort direction shared by every workspace. Defaults to oldest
// first ('asc'); only 'desc' flips it to newest first.
function parseSortDir(value) {
  return String(value || "asc").trim().toLowerCase() === "desc" ? "desc" : "asc";
}

function resolveCsWorkspaceFilters(query) {
  const actionType = normalizeAllowed(query.actionType, [
    "ALL",
    "LEAD_REPLACEMENT",
    "WAREHOUSE_DEBIT_NOTE_RAISED",
    "STORE_CREDIT_ISSUED",
    "REFUND_ISSUED"
  ], "ALL");
  const workStatus = normalizeAllowed(query.workStatus, ["ALL", "WORKED", "UNWORKED"], "ALL");
  const storeCreditFilter = normalizeAllowed(query.storeCreditFilter, ["ALL", "HAS_STORE_CREDIT", "NO_STORE_CREDIT"], "ALL");
  const assignment = normalizeAllowed(query.assignment, ["ALL", "MINE", "UNASSIGNED", "OTHERS"], "ALL");
  const payment = normalizeAllowed(query.payment, ["ALL", "COD", "PREPAID", "UNDEFINED"], "ALL");
  const search = String(query.search || "").trim();
  const sortDir = parseSortDir(query.sortDir);

  return { actionType, workStatus, storeCreditFilter, assignment, payment, search, sortDir };
}

function isTransitEligibleStatus(value) {
  const status = normalizeStatusValue(value);
  return [
    "READY FOR PICKUP",
    "READY TO SHIP",
    "SHIPPED",
    "IN TRANSIT",
    "OUT FOR DELIVERY",
    "OFD"
  ].includes(status);
}

function parseDbTimestamp(value) {
  if (!value) return null;
  let raw = String(value).trim();
  if (raw && /\d{2}:\d{2}/.test(raw) && !/[zZ]$/.test(raw) && !/[+-]\d{2}:?\d{2}$/.test(raw)) {
    raw = raw.replace(" ", "T") + "Z";
  }
  const date = new Date(raw);
  return Number.isNaN(date.getTime()) ? null : date;
}

function getIndiaDateKey(date) {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Kolkata",
    year: "numeric",
    month: "2-digit",
    day: "2-digit"
  }).formatToParts(date);
  const getPart = type => parts.find(part => part.type === type)?.value || "";
  return `${getPart("year")}-${getPart("month")}-${getPart("day")}`;
}

function isDoneToday(row) {
  const date = parseDbTimestamp(row.last_action_at);
  return Boolean(date && getIndiaDateKey(date) === getIndiaDateKey(new Date()));
}

function getIndiaTodayRange() {
  const [year, month, day] = getIndiaDateKey(new Date()).split("-").map(Number);
  const start = new Date(Date.UTC(year, month - 1, day) - (5.5 * 60 * 60 * 1000));
  return {
    start: start.toISOString(),
    end: new Date(start.getTime() + 24 * 60 * 60 * 1000).toISOString()
  };
}

function getLatestDecision(row) {
  const csRemark = String(row.cs_remarks || "").trim();
  const opsRemark = String(row.ops_remarks || "").trim();
  const csUpdatedAt = parseDbTimestamp(row.cs_updated_at);
  const opsUpdatedAt = parseDbTimestamp(row.ops_updated_at);

  if (csRemark && opsRemark && csUpdatedAt && opsUpdatedAt) {
    return (opsUpdatedAt.getTime() >= csUpdatedAt.getTime() ? opsRemark : csRemark).toUpperCase();
  }

  if (csRemark && opsRemark) {
    return String(row.ops_updated_at || "").trim() ? opsRemark.toUpperCase() : csRemark.toUpperCase();
  }

  return (opsRemark || csRemark).toUpperCase();
}

function shouldShowInRto(row) {
  const decision = getLatestDecision(row);
  const awbFilled = String(row.rto_awb || "").trim() !== "";
  const isCodCancelled =
    String(row.payment_method || "").trim().toUpperCase() === "COD" &&
    String(row.cancelled_at || "").trim() !== "";

  if (isCodCancelled) {
    return false;
  }

  if (["NEW ORDER CREATED", "REFUND", "CUSTOMER DENIED", "DO NOT REDISPATCH"].includes(decision)) {
    return false;
  }

  if (decision === "MANUALLY DISPATCHED") {
    return !awbFilled;
  }

  return true;
}

const WORKSPACE_SELECT = `
  id,
  order_id_clean,
  order_id,
  order_date,
  pickup_date,
  transit_days,
  customer_name,
  phone,
  payment_method,
  city,
  state,
  pincode,
  order_total,
  shopify_status,
  cancelled_at,
  tracking_link,
  courier_service,
  awb,
  current_status,
  delivered_date,
  attempt_count,
  dispatch_count,
  ops_agent,
  ops_remarks,
  ops_notes,
  ops_updated_at,
  quick_dispatch_remarks,
  punch_remarks,
  cs_agent,
  cs_remarks,
  cs_notes,
  cs_updated_at,
  rto_redispatch_date,
  rto_manual_dispatch_date,
  rto_courier_partner,
  rto_awb,
  rto_updated_at,
  last_action_by,
  last_action_at,
  created_at,
  updated_at,
  transition_tags,
  assigned_to_user_id,
  assigned_to_name
`;

async function fetchAllMasterOrders() {
  const rows = [];
  const chunkSize = 1000;

  for (let from = 0; ; from += chunkSize) {
    const { data, error } = await supabase
      .from("master_orders")
      .select(WORKSPACE_SELECT)
      .range(from, from + chunkSize - 1);

    if (error) throw error;
    rows.push(...(data || []));
    if (!data || data.length < chunkSize) break;
  }

  return rows;
}

async function getPreviousNdrSet(orderIds) {
  const ids = [...new Set(orderIds.filter(Boolean))];
  const previousNdr = new Set();
  const today = getIndiaDateKey(new Date());
  const chunkSize = 500;

  for (let i = 0; i < ids.length; i += chunkSize) {
    const chunk = ids.slice(i, i + chunkSize);
    const { data, error } = await supabase
      .from("order_journey_logs")
      .select("order_id_clean")
      .eq("event_type", "NDR")
      .lt("event_date", today)
      .in("order_id_clean", chunk);

    if (error) throw error;
    (data || []).forEach(row => previousNdr.add(row.order_id_clean));
  }

  return previousNdr;
}

async function getDoneTodaySet(orderIds, queueType) {
  const ids = [...new Set(orderIds.filter(Boolean))];
  const doneToday = new Set();
  const { start, end } = getIndiaTodayRange();
  const chunkSize = 500;

  for (let i = 0; i < ids.length; i += chunkSize) {
    const chunk = ids.slice(i, i + chunkSize);
    const { data, error } = await supabase
      .from("order_logs")
      .select("order_id_clean")
      .eq("queue_type", queueType)
      .gte("created_at", start)
      .lt("created_at", end)
      .in("order_id_clean", chunk);

    if (error) throw error;
    (data || []).forEach(row => doneToday.add(row.order_id_clean));
  }

  return doneToday;
}

async function getWorkspaceOrdersFallback(params) {
  const {
    type,
    search,
    payment,
    courier,
    transitDays,
    ndrFilter,
    rtoJourney,
    remark,
    remarks,
    transitionTag,
    currentUserId,
    page,
    pageSize,
    sortDir
  } = params;
  const searchValue = search.toLowerCase();
  const multiSearchTokens = classifyMultiSearchTokens(search);
  let rows = await fetchAllMasterOrders();

  rows = rows.filter(row =>
    !row.assigned_to_user_id || !currentUserId || row.assigned_to_user_id === currentUserId
  );

  rows = rows.filter(row => {
    if (type === "SEARCH") return true;
    if (type === "RTO") {
      const status = normalizeStatusValue(row.current_status);
      return (
        (status.includes("RTO") || status.includes("RETURNING") || status.includes("RETURNED")) &&
        shouldShowInRto(row)
      );
    }
    return isWorkspaceQueueMatch(row, type);
  });

  rows = rows.filter(row => matchesCourierFilter(row.courier_service, courier));

  if (searchValue) {
    rows = multiSearchTokens
      ? rows.filter(row => matchesMultiSearchTokens(row, multiSearchTokens))
      : rows.filter(row => [
        row.order_id_clean,
        row.order_id,
        row.customer_name,
        row.phone,
        row.awb
      ].some(value => String(value || "").toLowerCase().includes(searchValue)));
  }

  if (payment !== "ALL") {
    rows = rows.filter(row => {
      const rowPayment = String(row.payment_method || "").trim().toUpperCase();
      if (payment === "UNDEFINED") return rowPayment !== "COD" && rowPayment !== "PREPAID";
      return rowPayment === payment;
    });
  }

  if (["NDR", "OFD", "RTO", "SEARCH"].includes(type)) {
    rows = rows.filter(row => {
      const status = normalizeStatusValue(row.current_status);
      if (type === "SEARCH" && !isTransitEligibleStatus(status)) return false;
      if (type === "RTO") {
        const isReturning = status.includes("IN TRANSIT") || status.includes("RETURNING");
        if (!isReturning) return false;
      }
      if (transitDays === null) return true;
      if (!["SEARCH"].includes(type) && !Number.isFinite(Number(row.transit_days))) return false;
      return Number(row.transit_days) > transitDays;
    });
  }

  rows = rows.map(row => {
    const status = normalizeStatusValue(row.current_status);
    const hasRemark = Boolean(String(row.cs_remarks || row.ops_remarks || "").trim());
    const latestRemarkAt = [
      parseDbTimestamp(row.cs_updated_at),
      parseDbTimestamp(row.ops_updated_at)
    ].filter(Boolean).sort((a, b) => b - a)[0] || null;
    const isActionTakenNdr = status.includes("NDR") && hasRemark && latestRemarkAt
      ? getIndiaDateKey(latestRemarkAt) !== getIndiaDateKey(new Date())
      : false;
    return {
      ...row,
      is_action_taken_ndr: isActionTakenNdr,
      ndr_display_label: status.includes("NDR") && Number(row.attempt_count || 0) > 0
        ? `NDR - ${Number(row.attempt_count || 0)}`
        : status.includes("NDR")
          ? "NDR"
          : "",
      show_ofd_tag: status.includes("OUT FOR DELIVERY") || status.includes("OFD")
    };
  });

  if (type === "NDR") {
    rows = rows.filter(row => {
      const actionTaken = Boolean(row.is_action_taken_ndr);
      if (ndrFilter === "FRESH_NDR") return !actionTaken;
      if (ndrFilter === "ACTION_TAKEN") return actionTaken;
      if (ndrFilter === "WITHOUT_OFD") return !Boolean(row.show_ofd_tag);
      if (ndrFilter === "ONLY_OFD") return Boolean(row.show_ofd_tag);
      return true;
    });
  }

  if (rtoJourney === "NDR_TO_RTO") {
    rows = rows.filter(row => Array.isArray(row.transition_tags) && row.transition_tags.includes("NDR_TO_RTO"));
  } else if (rtoJourney === "DIRECT_RTO") {
    rows = rows.filter(row => !Array.isArray(row.transition_tags) || !row.transition_tags.includes("NDR_TO_RTO"));
  }

  if (transitionTag !== "ALL") {
    rows = rows.filter(row => Array.isArray(row.transition_tags) && row.transition_tags.includes(transitionTag));
  }

  if (remark || (Array.isArray(remarks) && remarks.length)) {
    const selectedRemarks = Array.isArray(remarks) && remarks.length
      ? remarks.map(value => String(value || "").trim().toUpperCase()).filter(Boolean)
      : [remark];
    rows = rows.filter(row => {
      const remarks = [row.cs_remarks, row.ops_remarks, row.cs_notes, row.ops_notes]
        .map(value => String(value || "").trim().toUpperCase())
        .filter(Boolean);
      return selectedRemarks.some(selected => remarks.includes(selected));
    });
  }

  const queueScopedDone = ["NDR", "OFD", "RTO"].includes(type);
  const doneTodaySet = queueScopedDone
    ? await getDoneTodaySet(rows.map(row => row.order_id_clean), type)
    : new Set();
  rows = rows.map(row => ({
    ...row,
    done_today: queueScopedDone
      ? doneTodaySet.has(row.order_id_clean)
      : isDoneToday(row)
  }));

  let finalVisibleRows = rows.filter(row =>
    !row.assigned_to_user_id || !currentUserId || row.assigned_to_user_id === currentUserId
  );
  if (["NDR", "OFD"].includes(type)) {
    const previousNdrSet = await getPreviousNdrSet(finalVisibleRows.map(row => row.order_id_clean));
    finalVisibleRows = finalVisibleRows.map(row => ({
      ...row,
      had_previous_ndr: previousNdrSet.has(row.order_id_clean)
    }));
  }

  const totalCount = finalVisibleRows.length;
  const stats = {
    totalMatchingCount: rows.length,
    visibleCount: rows.length,
    teamVisibleCount: rows.length,
    codCount: rows.filter(row => String(row.payment_method || "").trim().toUpperCase() === "COD").length,
    prepaidCount: rows.filter(row => String(row.payment_method || "").trim().toUpperCase() === "PREPAID").length,
    completedCount: rows.filter(row => row.done_today === true).length
  };

  // Mirror the SQL ordering: done-today rows sink, then by order date in the
  // requested direction (oldest first by default), with id as a stable tiebreaker.
  const dir = sortDir === "desc" ? -1 : 1;
  finalVisibleRows.sort((a, b) => {
    const doneCompare = Number(a.done_today === true) - Number(b.done_today === true);
    if (doneCompare !== 0) return doneCompare;

    const aDate = parseDbTimestamp(a.order_date)?.getTime() || 0;
    const bDate = parseDbTimestamp(b.order_date)?.getTime() || 0;
    if (aDate !== bDate) return (aDate - bDate) * dir;
    return Number(a.id || 0) - Number(b.id || 0);
  });

  const from = (page - 1) * pageSize;
  return {
    totalCount,
    stats,
    data: finalVisibleRows.slice(from, from + pageSize)
  };
}

function normalizeRpcPayload(data) {
  if (typeof data === "string") {
    return JSON.parse(data);
  }

  if (Array.isArray(data)) {
    const firstRow = data[0] || {};
    return (
      firstRow.get_workspace_orders_paginated ||
      firstRow.get_workspace_orders_paginated_v2 ||
      firstRow.result ||
      firstRow
    );
  }

  return data || {};
}

function resolveWorkspaceOrderFilters(query) {
  const type = normalizeAllowed(query.type, ["NDR", "OFD", "RTO", "SEARCH"], "NDR");
  const search = String(query.search || "").trim();
  const payment = normalizeAllowed(query.payment, ["ALL", "COD", "PREPAID", "UNDEFINED"], "ALL");
  const courier = normalizeCourierFilter(query.courier);
  const ndrFilter = normalizeAllowed(query.ndrFilter, ["ALL", "FRESH_NDR", "ACTION_TAKEN", "WITHOUT_OFD", "ONLY_OFD"], "ALL");
  const rtoJourney = normalizeAllowed(query.rtoJourney, ["ALL", "NDR_TO_RTO", "DIRECT_RTO"], "ALL");
  const remarks = (toFilterArray(query.remarks) || [])
    .map(value => String(value || "").trim().toUpperCase())
    .filter(Boolean);
  const rawRemark = String(query.remark || "").trim().toUpperCase();
  const remark = rawRemark === "ALL" ? "" : rawRemark;
  const transitionTag = normalizeAllowed(query.transitionTag, [
    "ALL",
    "NDR_TO_DELIVERED",
    "NDR_TO_RTO",
    "OFD_TO_DELIVERED",
    "OFD_TO_RTO",
    "RTO_TO_MANUAL_DISPATCH",
    "RTO_TO_NEW_ORDER_CREATED"
  ], "ALL");
  const parsedTransitDays = parseInt(query.transitDays, 10);
  const transitDays = [5, 7, 10].includes(parsedTransitDays) ? parsedTransitDays : null;
  const sortDir = parseSortDir(query.sortDir);

  return { type, search, payment, courier, transitDays, ndrFilter, rtoJourney, remark, remarks, transitionTag, sortDir };
}

async function getWorkspaceOrdersPage(filters, page, pageSize, currentUserId, signal = null) {
  const rpcParams = {
    p_type: filters.type,
    p_search: filters.search,
    p_payment: filters.payment,
    p_courier: filters.courier,
    p_transit_days: filters.transitDays,
    p_ndr_filter: filters.ndrFilter,
    p_rto_journey: filters.rtoJourney,
    p_transition_tag: filters.transitionTag,
    p_remark: filters.remark || "",
    p_remarks: filters.remarks && filters.remarks.length ? filters.remarks : null,
    p_current_user_id: currentUserId || null,
    p_page: page,
    p_page_size: pageSize,
    p_sort_dir: filters.sortDir || "asc"
  };

  let rpcQuery = supabase.rpc("get_workspace_orders_paginated", rpcParams);
  if (signal) rpcQuery = rpcQuery.abortSignal(signal);
  const { data, error } = await rpcQuery;
  if (error) {
    if (
      String(error.message || "").includes("Could not find the function")
      || /p_remark|get_workspace_orders_paginated/i.test(String(error.message || ""))
    ) {
      return getWorkspaceOrdersFallback({ ...filters, currentUserId, page, pageSize });
    }
    throw new Error(`${error.message}. Ensure sql/get_workspace_orders_paginated.sql has been run in Supabase.`);
  }

  return normalizeRpcPayload(data);
}

function latestWorkspaceExportFields(row, fallbackAgentName) {
  const csUpdatedAt = parseDbTimestamp(row.cs_updated_at);
  const opsUpdatedAt = parseDbTimestamp(row.ops_updated_at);
  const hasCs = Boolean(String(row.cs_remarks || row.cs_notes || row.cs_agent || "").trim());
  const hasOps = Boolean(String(row.ops_remarks || row.ops_notes || row.ops_agent || "").trim());
  const latestSection = hasOps && (!hasCs || !csUpdatedAt || (opsUpdatedAt && opsUpdatedAt.getTime() >= csUpdatedAt.getTime()))
    ? "OPS"
    : "CS";

  const sectionAgent = latestSection === "OPS" ? row.ops_agent : row.cs_agent;
  return {
    agentName: row.last_action_by || sectionAgent || fallbackAgentName || "",
    remarks: latestSection === "OPS" ? row.ops_remarks || "" : row.cs_remarks || "",
    note: latestSection === "OPS" ? row.ops_notes || "" : row.cs_notes || ""
  };
}

function workspaceExportCsvLine(row, fallbackAgentName) {
  const latest = latestWorkspaceExportFields(row, fallbackAgentName);
  return [
    csvEscape(row.order_id || row.order_id_clean || ""),
    csvEscape(row.awb || ""),
    csvEscape(row.current_status || ""),
    csvEscape(latest.agentName),
    csvEscape(latest.remarks),
    csvEscape(latest.note)
  ].join(",") + "\r\n";
}

// Accepts repeated query keys (?x=A&x=B) or a single comma-separated value.
// Returns null when nothing is selected so the RPC treats it as "no filter".
function toFilterArray(value) {
  if (value === undefined || value === null) return null;
  const raw = Array.isArray(value) ? value : String(value).split(",");
  const cleaned = raw.map(v => String(v).trim()).filter(Boolean);
  return cleaned.length ? cleaned : null;
}

function parseIsoDateParam(value) {
  const raw = String(value || "").trim();
  return /^\d{4}-\d{2}-\d{2}$/.test(raw) ? raw : null;
}

function parseUuidParam(value) {
  const raw = String(value || "").trim();
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(raw) ? raw : null;
}

function normalizeWorkScopeParam(value) {
  const raw = cleanText(value);
  if (!raw) return "EVERYTHING";
  const upper = raw.toUpperCase();
  if (upper === "ALL") return "EVERYTHING";
  if (upper === "ME") return "MY_WORK";
  if (["ALL_WORKED", "MY_WORK", "UNWORKED", "EVERYTHING"].includes(upper)) return upper;
  return "EVERYTHING";
}

const COD_CONFIRM_REMARKS = [
  "COD CONFIRMED",
  "CANCELLED ON SHOPIFY",
  "CREATED NEW ORDER",
  "ON HOLD"
];

const COD_RTO_CONVERSION_REMARKS = [
  "CONFIRM",
  "CANCEL",
  "ALREADY PLACED ORDER PREVIOUSLY",
  "NO RESPONSE/DISCONNECTED",
  "ANYTHING ELSE"
];

const CANCELLED_RETRY_REMARKS = [
  "CONFIRM",
  "CANCEL",
  "ALREADY PLACED ORDER PREVIOUSLY",
  "NO RESPONSE/DISCONNECTED",
  "ANYTHING ELSE"
];

const COD_CONFIRM_FIELDS = [
  "cod_confirm_remark",
  "cod_confirm_note",
  "c2p_converted",
  "c2p_new_order_created",
  "c2p_shopify_order_id"
];

const COD_RTO_CONVERSION_FIELDS = [
  "cod_confirm_remark",
  "cod_confirm_note",
  "cod_rto_converted_by",
  "cod_rto_converted_at"
];

const CANCELLED_RETRY_FIELDS = [
  "cancelled_retry_converted",
  "cancelled_retry_remark",
  "cancelled_retry_note",
  "cancelled_retry_order_id"
];

function cleanText(value) {
  return String(value ?? "").trim();
}

function canCodWorkspaceAccess(req) {
  return hasPermission(req.user, "codWorkspaceAccess");
}

function requireCodClaimOwnership(row, req) {
  const currentUserId = req.user?.id || null;
  const assignedTo = row?.cod_assigned_to_user_id || null;
  if (!assignedTo) {
    const err = new Error("Assign this ticket to yourself before saving.");
    err.statusCode = 409;
    throw err;
  }
  if (!currentUserId || String(assignedTo) !== String(currentUserId)) {
    const err = new Error("This ticket is assigned to another agent.");
    err.statusCode = 409;
    throw err;
  }
}

function codQueryParams(query, pageSizeOverride, currentUser = null) {
  const requestedPageSize = parseInt(query.pageSize, 10) || 50;
  const pageSize = pageSizeOverride || Math.min(Math.max(requestedPageSize, 1), 100);
  return {
    p_search: cleanText(query.search),
    p_date_from: parseIsoDateParam(query.dateFrom),
    p_date_to: parseIsoDateParam(query.dateTo),
    p_payment_filter: normalizeAllowed(query.paymentFilter, ["COD_ONLY", "PREPAID", "UNKNOWN", "ALL"], "COD_ONLY"),
    p_fulfillment_filter: normalizeAllowed(query.fulfillmentFilter, ["UNFULFILLED", "FULFILLED", "ALL"], "UNFULFILLED"),
    p_active_filter: normalizeAllowed(query.activeFilter, ["ACTIVE", "ALL", "CANCELLED"], "ACTIVE"),
    p_remark: normalizeAllowed(query.remark, ["ALL", ...COD_CONFIRM_REMARKS], "ALL"),
    p_view: normalizeAllowed(query.view, ["CONFIRMATION", "RETRY", "CONVERSION"], "CONFIRMATION"),
    p_confirm_status: normalizeAllowed(
      query.confirmStatus,
      ["ALL", "COD_CONFIRMED", "NOT_CONFIRMED"],
      "ALL"
    ),
    p_current_user_id: currentUser?.id || null,
    p_current_user_role: currentUser?.userRole || null,
    p_page: Math.max(parseInt(query.page, 10) || 1, 1),
    p_page_size: pageSize,
    p_sort_dir: parseSortDir(query.sortDir)
  };
}

function normalizeOrderIdList(body) {
  const raw = Array.isArray(body?.order_ids)
    ? body.order_ids
    : Array.isArray(body?.orderIds)
      ? body.orderIds
      : body?.order_id_clean
        ? [body.order_id_clean]
        : [];
  return [...new Set(raw.map(value => String(value || "").trim()).filter(Boolean))];
}

function isAdminClaimOwner(req) {
  return req.user?.userRole === "ADMIN";
}

async function fetchOpsAssignmentRows(orderIds) {
  if (!orderIds.length) return [];
  const { data, error } = await supabase
    .from("master_orders")
    .select("order_id_clean, ops_assigned_to_user_id, ops_assigned_to_name, quick_dispatch_status, quick_dispatch_by_user_id, punch_status, punched_by_user_id, shopify_status, awb")
    .in("order_id_clean", orderIds);
  if (error) throw error;
  return Array.isArray(data) ? data : [];
}

function requireOpsClaimOwnership(row, req) {
  const currentUserId = req.user?.id || null;
  const assignedTo = row?.ops_assigned_to_user_id || null;
  if (!assignedTo) {
    const err = new Error("Assign this ticket to yourself before saving.");
    err.statusCode = 409;
    throw err;
  }
  if (!currentUserId || String(assignedTo) !== String(currentUserId)) {
    const err = new Error("This ticket is assigned to another agent.");
    err.statusCode = 409;
    throw err;
  }
}

function codCsvLine(row, view = "CONFIRMATION") {
  const awbCell = row.awb ? `="${String(row.awb).replace(/"/g, "")}"` : "";
  if (view === "RETRY") {
    return [
      csvEscape(row.order_id || row.order_id_clean || ""),
      csvEscape(row.cod_confirm_remark || ""),
      csvEscape(row.cancelled_retry_converted || ""),
      csvEscape(row.cancelled_retry_order_id || ""),
      csvEscape(row.cancelled_retry_remark || ""),
      csvEscape(row.cancelled_retry_note || ""),
      csvEscape(row.cancelled_retry_agent_name || ""),
      csvEscape(row.cancelled_retry_updated_at || "")
    ].join(",") + "\r\n";
  }
  if (view === "CONVERSION") {
    return [
      csvEscape(row.order_id || row.order_id_clean || ""),
      csvEscape(row.order_date || ""),
      csvEscape(row.customer_name || ""),
      csvEscape(row.phone || ""),
      csvEscape(row.payment_method || ""),
      csvEscape(row.current_status || ""),
      csvEscape(row.cod_confirm_remark || ""),
      csvEscape(row.cod_confirm_note || ""),
      csvEscape(row.cod_rto_converted_by || ""),
      csvEscape(row.cod_rto_converted_at || "")
    ].join(",") + "\r\n";
  }
  return [
    csvEscape(row.order_id || row.order_id_clean || ""),
    csvEscape(row.order_date || ""),
    csvEscape(row.customer_name || ""),
    csvEscape(row.phone || ""),
    csvEscape(row.payment_method || ""),
    csvEscape(row.courier_service || ""),
    csvEscape(awbCell),
    csvEscape(row.current_status || ""),
    csvEscape(row.cod_confirm_remark || ""),
    csvEscape(row.cod_confirm_note || ""),
    csvEscape(row.cod_confirmed_by || ""),
    csvEscape(row.cod_confirmed_at || ""),
    csvEscape(row.c2p_converted || ""),
    csvEscape(row.c2p_new_order_created || ""),
    csvEscape(row.c2p_shopify_order_id || ""),
    csvEscape(row.cod_confirm_agent_name || ""),
    csvEscape(row.cod_confirm_updated_at || "")
  ].join(",") + "\r\n";
}

async function insertCodOrderLogs({ orderId, actionId, agentName, agentUserId, agentRole, queueType, statusAtAction, awbAtAction, changes, actionSection = "COD_CONFIRMATION" }) {
  const snapshotRows = changes.map(change => ({
    order_id_clean: orderId,
    action_section: actionSection,
    field_name: change.field,
    old_value: change.oldValue,
    new_value: change.newValue,
    agent_name: agentName,
    action_id: actionId,
    agent_user_id: agentUserId,
    agent_role: agentRole,
    queue_type: queueType,
    status_at_action: statusAtAction ?? null,
    awb_at_action: awbAtAction ?? null
  }));

  const minimalRows = snapshotRows.map(row => ({
    order_id_clean: row.order_id_clean,
    action_section: row.action_section,
    field_name: row.field_name,
    old_value: row.old_value,
    new_value: row.new_value,
    agent_name: row.agent_name,
    action_id: row.action_id
  }));

  let error = (await supabase.from("order_logs").insert(snapshotRows)).error;
  if (error && /column .* does not exist|could not find|schema cache|PGRST204/i.test(error.message || "")) {
    error = (await supabase.from("order_logs").insert(minimalRows)).error;
  }
  if (error) throw error;
}

async function saveCodFields({ orderId, fields, submitted, systemPatch, req, queueType }) {
  const { data: row, error: fetchError } = await supabase
    .from("master_orders")
    .select("*")
    .eq("order_id_clean", orderId)
    .single();
  if (fetchError) throw fetchError;
  requireCodClaimOwnership(row, req);

  const changes = fields
    .filter(field => Object.prototype.hasOwnProperty.call(submitted, field))
    .map(field => ({
      field,
      oldValue: cleanText(row[field]),
      newValue: cleanText(submitted[field])
    }))
    .filter(change => change.oldValue !== change.newValue);

  if (!changes.length) {
    const err = new Error("No changes detected");
    err.statusCode = 400;
    throw err;
  }

  const actionId = crypto.randomUUID();
  const agentName = req.user?.employeeName || "";
  await insertCodOrderLogs({
    orderId,
    actionId,
    agentName,
    agentUserId: req.user?.id || null,
    agentRole: req.user?.userRole || null,
    queueType,
    statusAtAction: row.current_status,
    awbAtAction: row.awb,
    changes
  });

  const now = new Date().toISOString();
  const { error: updateError } = await supabase
    .from("master_orders")
    .update({
      ...systemPatch,
      cod_assigned_to_user_id: null,
      cod_assigned_to_name: null,
      cod_assigned_view: null,
      cod_assigned_at: null,
      last_action_by: agentName || null,
      last_action_at: now,
      updated_at: now
    })
    .eq("order_id_clean", orderId);

  if (updateError) {
    await supabase.from("order_logs").delete().eq("action_id", actionId);
    throw updateError;
  }

  return { actionId, logsInserted: changes.length };
}

async function deleteCodFields({ orderId, fields, systemPatch, req, queueType }) {
  const { data: row, error: fetchError } = await supabase
    .from("master_orders")
    .select("cod_assigned_to_user_id")
    .eq("order_id_clean", orderId)
    .single();
  if (fetchError) throw fetchError;
  requireCodClaimOwnership(row, req);

  const now = new Date().toISOString();
  const { error: updateError } = await supabase
    .from("master_orders")
    .update({
      ...systemPatch,
      cod_assigned_to_user_id: null,
      cod_assigned_to_name: null,
      cod_assigned_view: null,
      cod_assigned_at: null,
      last_action_by: req.user?.employeeName || null,
      last_action_at: now,
      updated_at: now
    })
    .eq("order_id_clean", orderId);

  if (updateError) throw updateError;

  return { deleted: true };
}

function assignmentError(message, statusCode) {
  const err = new Error(message);
  err.statusCode = statusCode;
  return err;
}

// Shared assign/clear flow for the COD and ABC ticket workspaces. They run the
// same logic against different tables/columns, so the only differences are
// passed in via config. OPS keeps its own handler (different permission model
// and response contract), so it is intentionally not routed through here.
async function assignTickets({
  ids, req, view, table, idCol, userCol, nameCol, viewCol, atCol, canEdit,
  missingMessage, extraFields
}) {
  if (!ids.length) throw assignmentError(missingMessage, 400);
  if (!canEdit(req)) throw assignmentError("Workspace edit access required", 403);

  const { data: rows, error: fetchError } = await supabase
    .from(table)
    .select(`${idCol}, ${userCol}`)
    .in(idCol, ids);
  if (fetchError) throw fetchError;
  const rowList = Array.isArray(rows) ? rows : [];
  if (rowList.length !== ids.length) {
    throw assignmentError("One or more tickets could not be found.", 404);
  }
  if (rowList.some(row => row[userCol])) {
    throw assignmentError("One or more tickets are already assigned.", 409);
  }

  const now = new Date().toISOString();
  const { data, error } = await supabase
    .from(table)
    .update({
      [userCol]: req.user.id || null,
      [nameCol]: req.user.employeeName || null,
      [viewCol]: view,
      [atCol]: now,
      ...(extraFields ? extraFields(now) : {})
    })
    .in(idCol, ids)
    .is(userCol, null)
    .select(`${idCol}, ${userCol}, ${nameCol}, ${viewCol}, ${atCol}`);

  if (error) throw error;
  return Array.isArray(data) ? data : [];
}

async function clearTickets({
  ids, req, table, idCol, userCol, nameCol, viewCol, atCol, canEdit,
  missingMessage, extraFields
}) {
  if (!ids.length) throw assignmentError(missingMessage, 400);
  if (!canEdit(req)) throw assignmentError("Workspace edit access required", 403);

  const { data: rows, error: fetchError } = await supabase
    .from(table)
    .select(`${idCol}, ${userCol}`)
    .in(idCol, ids);
  if (fetchError) throw fetchError;
  const rowList = Array.isArray(rows) ? rows : [];
  if (rowList.length !== ids.length) {
    throw assignmentError("One or more tickets could not be found.", 404);
  }
  if (!isAdminClaimOwner(req)) {
    const blocked = rowList.filter(row => String(row[userCol] || "") !== String(req.user.id || ""));
    if (blocked.length) {
      throw assignmentError("One or more tickets are not assigned to you.", 409);
    }
  }

  const updateQuery = supabase
    .from(table)
    .update({
      [userCol]: null,
      [nameCol]: null,
      [viewCol]: null,
      [atCol]: null,
      ...(extraFields ? extraFields(new Date().toISOString()) : {})
    })
    .in(idCol, ids)
    .select(`${idCol}, ${userCol}, ${nameCol}, ${viewCol}, ${atCol}`);

  const { data, error } = isAdminClaimOwner(req)
    ? await updateQuery
    : await updateQuery.eq(userCol, req.user.id || null);

  if (error) throw error;
  return Array.isArray(data) ? data : [];
}

const COD_ASSIGNMENT_CONFIG = {
  table: "master_orders",
  idCol: "order_id_clean",
  userCol: "cod_assigned_to_user_id",
  nameCol: "cod_assigned_to_name",
  viewCol: "cod_assigned_view",
  atCol: "cod_assigned_at",
  canEdit: canCodWorkspaceAccess,
  missingMessage: "order_id_clean missing"
};

async function updateCodAssignment({ orderIds, req, workspaceView }) {
  return assignTickets({ ...COD_ASSIGNMENT_CONFIG, ids: orderIds, req, view: workspaceView });
}

async function clearCodAssignment({ orderIds, req }) {
  return clearTickets({ ...COD_ASSIGNMENT_CONFIG, ids: orderIds, req });
}

const ABC_REMARKS = [
  "CONFIRM",
  "CANCEL (PRICE)",
  "CANCEL (DELIVERY CONCERN)",
  "CANCEL (NEED FAMILY APPROVAL)",
  "CANCEL (COMPARING BRANDS)",
  "CANCEL (PAYMENT ISSUES)",
  "CANCEL (JUST BROWSING)",
  "HOLD",
  "ALREADY PLACED ORDER PREVIOUSLY",
  "NO RESPONSE/DISCONNECTED",
  "ANYTHING ELSE"
];

function canAbcWorkspaceAccess(req) {
  return hasPermission(req.user, "abcWorkspaceAccess");
}

function abcQueryParams(query, currentUser = null) {
  const requestedPageSize = parseInt(query.pageSize, 10) || 50;
  const pageSize = Math.min(Math.max(requestedPageSize, 1), 100);
  const dateMode = normalizeAllowed(query.dateMode, ["LEAD", "WORK"], "LEAD");
  const dateFrom = parseIsoDateParam(query.dateFrom || query.workDateFrom || query.leadDateFrom || query.from);
  const dateTo = parseIsoDateParam(query.dateTo || query.workDateTo || query.leadDateTo || query.to);
  return {
    p_search: cleanText(query.search),
    p_date_mode: dateMode,
    p_date_from: dateFrom,
    p_date_to: dateTo,
    p_status: normalizeAllowed(query.status, ["ALL", "PENDING", "DONE"], "ALL"),
    p_remark: normalizeAllowed(query.remark, ["ALL", ...ABC_REMARKS], "ALL"),
    p_worked_by_user_id: parseUuidParam(query.workedByUserId || query.agentUserId || query.workedBy),
    p_worked_by_name: cleanText(query.workedByName || query.agentName || query.workedByNameFallback) || null,
    p_current_user_id: currentUser?.id || null,
    p_current_user_role: currentUser?.userRole || null,
    p_page: Math.max(parseInt(query.page, 10) || 1, 1),
    p_page_size: pageSize,
    p_sort_dir: parseSortDir(query.sortDir)
  };
}

function normalizeAbcLeadIdList(body) {
  const raw = Array.isArray(body?.lead_ids)
    ? body.lead_ids
    : Array.isArray(body?.leadIds)
      ? body.leadIds
      : body?.lead_id
        ? [body.lead_id]
        : [];
  return [...new Set(raw.map(value => String(value || "").trim()).filter(Boolean))];
}

function buildAbcOrdersCacheKey(user, params) {
  return JSON.stringify({
    userId: user?.id || null,
    userRole: user?.userRole || null,
    abcWorkspaceAccess: user?.abcWorkspaceAccess || false,
    params
  });
}

function readAbcOrdersCache(key) {
  const entry = abcOrdersCache.get(key);
  if (!entry) return null;
  if (Date.now() - entry.cachedAt > ABC_ORDERS_CACHE_TTL_MS) {
    abcOrdersCache.delete(key);
    return null;
  }
  return entry.value;
}

function writeAbcOrdersCache(key, value) {
  abcOrdersCache.set(key, {
    cachedAt: Date.now(),
    value
  });
  while (abcOrdersCache.size > ABC_ORDERS_CACHE_MAX_ENTRIES) {
    const oldestKey = abcOrdersCache.keys().next().value;
    if (oldestKey === undefined) break;
    abcOrdersCache.delete(oldestKey);
  }
}

function clearAbcOrdersCache() {
  abcOrdersCache.clear();
  abcOrdersInFlight.clear();
}

async function getCachedAbcOrdersResponse({ cacheKey, canUseCache, loader }) {
  if (canUseCache) {
    const cached = readAbcOrdersCache(cacheKey);
    if (cached) return cached;
    const inFlight = abcOrdersInFlight.get(cacheKey);
    if (inFlight) return inFlight;
  }

  const promise = (async () => {
    const value = await loader();
    if (canUseCache) writeAbcOrdersCache(cacheKey, value);
    return value;
  })();

  if (canUseCache) {
    abcOrdersInFlight.set(cacheKey, promise);
  }

  try {
    return await promise;
  } finally {
    if (canUseCache) abcOrdersInFlight.delete(cacheKey);
  }
}

function buildCodOrdersCacheKey(user, params) {
  return JSON.stringify({
    userId: user?.id || null,
    userRole: user?.userRole || null,
    codWorkspaceAccess: user?.codWorkspaceAccess || false,
    params
  });
}

function readCodOrdersCache(key) {
  const entry = codOrdersCache.get(key);
  if (!entry) return null;
  if (Date.now() - entry.cachedAt > COD_ORDERS_CACHE_TTL_MS) {
    codOrdersCache.delete(key);
    return null;
  }
  return entry.value;
}

function writeCodOrdersCache(key, value) {
  codOrdersCache.set(key, { cachedAt: Date.now(), value });
  while (codOrdersCache.size > COD_ORDERS_CACHE_MAX_ENTRIES) {
    const oldestKey = codOrdersCache.keys().next().value;
    if (oldestKey === undefined) break;
    codOrdersCache.delete(oldestKey);
  }
}

function clearCodOrdersCache() {
  const entriesCleared = codOrdersCache.size;
  codOrdersCache.clear();
  for (const entry of codOrdersInFlight.values()) entry.controller.abort();
  codOrdersInFlight.clear();
  logCodEvent({
    event: "cod_cache_invalidated",
    timestamp: new Date().toISOString(),
    entries_cleared: entriesCleared
  });
}

async function getCachedCodOrdersResponse({ cacheKey, canUseCache, req, loader }) {
  if (canUseCache) {
    const cached = readCodOrdersCache(cacheKey);
    if (cached) return { value: cached, cacheHit: true, coalesced: false };
  }

  let record = canUseCache ? codOrdersInFlight.get(cacheKey) : null;
  const coalesced = Boolean(record);
  if (!record) {
    const controller = new AbortController();
    record = { controller, waiters: 0, promise: null };
    record.promise = (async () => {
      const value = await loader(controller.signal);
      if (canUseCache) writeCodOrdersCache(cacheKey, value);
      return value;
    })().finally(() => {
      if (canUseCache && codOrdersInFlight.get(cacheKey) === record) codOrdersInFlight.delete(cacheKey);
    });
    if (canUseCache) codOrdersInFlight.set(cacheKey, record);
  }

  record.waiters += 1;
  let released = false;
  const release = () => {
    if (released) return;
    released = true;
    req.off("aborted", release);
    record.waiters = Math.max(record.waiters - 1, 0);
    if (record.waiters === 0 && (!canUseCache || codOrdersInFlight.get(cacheKey) === record)) record.controller.abort();
  };
  req.once("aborted", release);
  try {
    return { value: await record.promise, cacheHit: false, coalesced };
  } finally {
    release();
  }
}

async function executeCodRpc(params, { req, source, signal }) {
  const startedAt = Date.now();
  codRpcInFlightCount += 1;
  logCodEvent({
    event: "cod_rpc_start",
    timestamp: new Date().toISOString(),
    source,
    in_flight_before: codRpcInFlightCount - 1,
    params: summarizeCodRpcParams(params)
  });
  try {
    const { data, error } = await supabase
      .rpc("get_cod_confirmation_orders_paginated", params)
      .abortSignal(signal);
    if (error) throw new Error(`${error.message}. Ensure sql/get_cod_confirmation_orders_paginated.sql has been run in Supabase.`);
    const payload = normalizeRpcPayload(data);
    logCodEvent({
      event: "cod_rpc_finish",
      timestamp: new Date().toISOString(),
      source,
      duration_ms: Date.now() - startedAt,
      rows: Array.isArray(payload?.data) ? payload.data.length : 0,
      total_count: Number(payload?.totalCount || 0),
      in_flight_after: Math.max(codRpcInFlightCount - 1, 0)
    });
    return payload;
  } catch (error) {
    logCodEvent({
      event: "cod_rpc_error",
      timestamp: new Date().toISOString(),
      source,
      duration_ms: Date.now() - startedAt,
      aborted: Boolean(req?.aborted || error?.name === "AbortError"),
      message: error?.message || String(error)
    });
    throw error;
  } finally {
    codRpcInFlightCount = Math.max(codRpcInFlightCount - 1, 0);
  }
}

async function fetchAbcAssignmentRows(leadIds) {
  if (!leadIds.length) return [];
  const { data, error } = await supabase
    .from("abc_leads")
    .select("id, assigned_to_user_id, assigned_to_name")
    .in("id", leadIds);
  if (error) throw error;
  return Array.isArray(data) ? data : [];
}

function requireAbcClaimOwnership(row, req) {
  const currentUserId = req.user?.id || null;
  const assignedTo = row?.assigned_to_user_id || null;
  if (!assignedTo) {
    const err = new Error("Assign this ticket to yourself before saving.");
    err.statusCode = 409;
    throw err;
  }
  if (!currentUserId || String(assignedTo) !== String(currentUserId)) {
    const err = new Error("This ticket is assigned to another agent.");
    err.statusCode = 409;
    throw err;
  }
}

const ABC_ASSIGNMENT_CONFIG = {
  table: "abc_leads",
  idCol: "id",
  userCol: "assigned_to_user_id",
  nameCol: "assigned_to_name",
  viewCol: "assigned_view",
  atCol: "assigned_at",
  canEdit: canAbcWorkspaceAccess,
  missingMessage: "lead_id missing",
  extraFields: now => ({ updated_at: now })
};

async function updateAbcAssignment({ leadIds, req }) {
  const numericIds = leadIds.map(value => Number(value)).filter(Number.isSafeInteger);
  if (numericIds.length !== leadIds.length) throw assignmentError("lead_id missing", 400);
  const { data, error } = await supabase.rpc("assign_abc_workspace_tickets", {
    p_lead_ids: numericIds,
    p_user_id: req.user.id || null,
    p_agent_name: req.user.employeeName || null
  });
  if (error) throw error;
  return Array.isArray(data) ? data : [];
}

async function clearAbcAssignment({ leadIds, req }) {
  return clearTickets({ ...ABC_ASSIGNMENT_CONFIG, ids: leadIds, req });
}

app.get("/api/abc/orders", requireAuth, requireAbcWorkspaceAccess, async (req, res) => {
  try {
    const params = abcQueryParams(req.query, req.user);
    const cacheKey = buildAbcOrdersCacheKey(req.user, params);
    const canUseCache = String(req.query.refresh || "") !== "1";
    const cacheHit = canUseCache && Boolean(readAbcOrdersCache(cacheKey));
    const inFlight = canUseCache && abcOrdersInFlight.has(cacheKey);
    const rawRequestSource = String(req.get("x-abc-request-source") || req.query.requestSource || "unknown").slice(0, 80);
    const requestSource = /^(initial|search|pagination|refresh|assignment|bulk-assignment|save|delete|empty-page-fallback|filter:[a-z-]+)$/.test(rawRequestSource)
      ? rawRequestSource
      : "other";
    const payload = await getCachedAbcOrdersResponse({
      cacheKey,
      canUseCache,
      loader: async () => {
        const startedAt = Date.now();
        const rpcAbortController = new AbortController();
        const abortRpc = () => rpcAbortController.abort();
        req.once("aborted", abortRpc);
        abcRpcInFlightCount += 1;
        logAbcEvent({
          event: "abc_rpc_start",
          timestamp: new Date().toISOString(),
          source: requestSource,
          in_flight_before: abcRpcInFlightCount - 1,
          params: summarizeAbcRpcParams(params)
        });
        try {
          const { data, error } = await supabase
            .rpc("get_abc_workspace_orders_paginated", params)
            .abortSignal(rpcAbortController.signal);
          if (error) {
            const message = String(error.message || error);
            const rpcDefinitionMissing = error.code === "PGRST202"
              || /could not find the function|schema cache/i.test(message);
            if (rpcDefinitionMissing) {
              throw new Error(`${message}. Ensure sql/get_abc_workspace_orders_paginated.sql has been run in Supabase.`);
            }
            throw error;
          }
          const payload = normalizeRpcPayload(data);
          logAbcEvent({
            event: "abc_rpc_finish",
            timestamp: new Date().toISOString(),
            source: requestSource,
            duration_ms: Date.now() - startedAt,
            rows: Array.isArray(payload?.data) ? payload.data.length : 0,
            total_count: Number(payload?.totalCount || 0),
            in_flight_after: Math.max(abcRpcInFlightCount - 1, 0)
          });
          return payload;
        } catch (error) {
          logAbcEvent({
            event: "abc_rpc_error",
            timestamp: new Date().toISOString(),
            source: requestSource,
            duration_ms: Date.now() - startedAt,
            aborted: Boolean(req.aborted || error?.name === "AbortError"),
            message: error?.message || String(error)
          });
          throw error;
        } finally {
          abcRpcInFlightCount = Math.max(abcRpcInFlightCount - 1, 0);
          req.off("aborted", abortRpc);
        }
      }
    });
    logAbcEvent({
      event: "abc_request_finish",
      timestamp: new Date().toISOString(),
      source: requestSource,
      cache_hit: cacheHit,
      coalesced_in_flight: Boolean(inFlight),
      params: summarizeAbcRpcParams(params)
    });
    res.json({
      success: true,
      page: Number(payload.page ?? params.p_page),
      pageSize: Number(payload.pageSize ?? params.p_page_size),
      totalCount: Number(payload.totalCount ?? 0),
      totalPages: Number(payload.totalPages ?? 0),
      summary: payload.summary || {},
      agentOptions: Array.isArray(payload.agentOptions) ? payload.agentOptions : [],
      data: Array.isArray(payload.data) ? payload.data : []
    });
  } catch (err) {
    if (req.aborted) return;
    logServerError("abc/orders", err);
    res.status(500).json({ success: false, error: err.message });
  }
});

app.post("/api/abc/assign-ticket", requireAuth, requireAbcWorkspaceAccess, async (req, res) => {
  try {
    const leadIds = normalizeAbcLeadIdList(req.body);
    const data = await updateAbcAssignment({ leadIds, req });
    if (!data.length) {
      return res.status(409).json({ success: false, error: "This ticket is already assigned to another agent." });
    }
    if (data.length !== leadIds.length) {
      return res.status(409).json({ success: false, error: "One or more tickets were already assigned." });
    }
    clearAbcOrdersCache();
    res.json({ success: true, updated: data.length, data });
  } catch (err) {
    logServerError("abc/assign-ticket", err);
    res.status(err.statusCode || 500).json({ success: false, error: err.message });
  }
});

app.post("/api/abc/unassign-ticket", requireAuth, requireAbcWorkspaceAccess, async (req, res) => {
  try {
    const leadIds = normalizeAbcLeadIdList(req.body);
    const data = await clearAbcAssignment({ leadIds, req });
    if (!data.length) {
      return res.status(409).json({ success: false, error: "This ticket is not assigned to you." });
    }
    if (data.length !== leadIds.length && !isAdminClaimOwner(req)) {
      return res.status(409).json({ success: false, error: "One or more tickets are not assigned to you." });
    }
    clearAbcOrdersCache();
    res.json({ success: true, updated: data.length, data });
  } catch (err) {
    logServerError("abc/unassign-ticket", err);
    res.status(err.statusCode || 500).json({ success: false, error: err.message });
  }
});

app.post("/api/abc/save", requireAuth, async (req, res) => {
  try {
    if (!canAbcWorkspaceAccess(req)) {
      return res.status(403).json({ success: false, error: "Workspace edit access required" });
    }

    const leadId = Number(req.body?.lead_id || req.body?.leadId || 0);
    const remark = normalizeAllowed(req.body?.remark, ["", ...ABC_REMARKS], "");
    const notes = cleanText(req.body?.notes);
    const draftOrderId = cleanText(req.body?.draft_order_id || req.body?.draftOrderId);
    const conversions = Array.isArray(req.body?.conversions) ? req.body.conversions : [];

    if (!leadId) {
      return res.status(400).json({ success: false, error: "lead_id missing" });
    }
    if (!remark) {
      return res.status(400).json({ success: false, error: "Valid ABC remark is required" });
    }

    const sanitizedConversions = remark === "CONFIRM"
      ? conversions.map(row => ({
          shopify_order_id: cleanText(row?.shopify_order_id || row?.shopifyOrderId),
          payment_method: (() => {
            const raw = cleanText(row?.payment_method || row?.paymentMethod);
            return raw ? raw.toUpperCase() : "";
          })(),
          order_value: (() => {
            const raw = String(row?.order_value ?? row?.orderValue ?? "").trim();
            return raw === "" ? null : Number(raw);
          })()
        }))
      : [];

    if (remark === "CONFIRM") {
      if (!sanitizedConversions.length) {
        return res.status(400).json({ success: false, error: "Add at least one Shopify order ID for CONFIRM remarks" });
      }
      const seen = new Set();
      const duplicateIds = [];
      for (const row of sanitizedConversions) {
        if (!row.shopify_order_id) {
          return res.status(400).json({ success: false, error: "Shopify order ID is required for CONFIRM remarks" });
        }
        const normalized = row.shopify_order_id.replace(/[#\s]/g, "").trim().toUpperCase();
        if (seen.has(normalized)) duplicateIds.push(row.shopify_order_id);
        else seen.add(normalized);
      }
      if (duplicateIds.length) {
        return res.status(400).json({
          success: false,
          error: `Duplicate Shopify order ID(s) in the same save: ${[...new Set(duplicateIds)].join(", ")}`
        });
      }
    }

    const { data, error } = await supabase.rpc("save_abc_workspace_case", {
      p_abc_lead_id: leadId,
      p_agent_name: req.user.employeeName || null,
      p_agent_user_id: req.user.id || null,
      p_remark: remark,
      p_notes: notes,
      p_draft_order_id: draftOrderId,
      p_conversions: sanitizedConversions
    });

    if (error) throw error;
    clearAbcOrdersCache();
    res.json({ success: true, data });
  } catch (err) {
    logServerError("abc/save", err);
    res.status(err.statusCode || 500).json({ success: false, error: err.message });
  }
});

app.post("/api/abc/delete", requireAuth, requireRemarkDeleteAccess, async (req, res) => {
  try {
    const leadId = Number(req.body?.lead_id || req.body?.leadId || 0);
    if (!leadId) {
      return res.status(400).json({ success: false, error: "lead_id missing" });
    }

    const { data, error } = await supabase.rpc("delete_abc_workspace_case", {
      p_abc_lead_id: leadId,
      p_agent_user_id: req.user.id || null,
      p_agent_name: req.user.employeeName || null
    });

    if (error) throw error;
    clearAbcOrdersCache();
    res.json({ success: true, data });
  } catch (err) {
    logServerError("abc/delete", err);
    res.status(err.statusCode || 500).json({ success: false, error: err.message });
  }
});

// Repeat Customers queue (ABC workspace tab): customers whose last order was
// delivered exactly 60 IST-calendar days before the reference date. Runs on the
// same assign/clear/save shape as ABC, but against master_orders rows (each
// qualifying case maps to one specific anchor order).
const REPEAT_CUSTOMER_ASSIGNMENT_CONFIG = {
  table: "master_orders",
  idCol: "order_id_clean",
  userCol: "repeat_customer_assigned_to_user_id",
  nameCol: "repeat_customer_assigned_to_name",
  viewCol: "repeat_customer_assigned_view",
  atCol: "repeat_customer_assigned_at",
  canEdit: canAbcWorkspaceAccess,
  missingMessage: "order_id_clean missing"
};

function repeatCustomerQueryParams(query, currentUser = null) {
  const requestedPageSize = parseInt(query.pageSize, 10) || 50;
  const pageSize = Math.min(Math.max(requestedPageSize, 1), 100);
  return {
    p_reference_date: parseIsoDateParam(query.referenceDate || query.date) || null,
    p_search: cleanText(query.search),
    p_remark_filter: normalizeAllowed(query.remarkFilter, ["ALL", "RECEIVED", "NOT_RECEIVED", "HOLD", "PENDING"], "ALL"),
    p_order_status_filter: normalizeAllowed(query.orderStatusFilter, ["ALL", "ORDER_PLACED", "ORDER_NOT_PLACED", "HOLD"], "ALL"),
    p_current_user_id: currentUser?.id || null,
    p_current_user_role: currentUser?.userRole || null,
    p_page: Math.max(parseInt(query.page, 10) || 1, 1),
    p_page_size: pageSize,
    p_sort_dir: parseSortDir(query.sortDir)
  };
}

function normalizeRepeatOrderIdList(body) {
  const raw = Array.isArray(body?.order_id_clean)
    ? body.order_id_clean
    : Array.isArray(body?.orderIdCleans)
      ? body.orderIdCleans
      : body?.orderIdClean
        ? [body.orderIdClean]
        : [];
  return [...new Set(raw.map(value => String(value || "").trim()).filter(Boolean))];
}

app.get("/api/repeat-customers/orders", requireAuth, requireAbcWorkspaceAccess, async (req, res) => {
  try {
    const params = repeatCustomerQueryParams(req.query, req.user);
    const { data, error } = await supabase.rpc("get_repeat_customers_paginated", params);
    if (error) throw new Error(`${error.message}. Ensure sql/get_repeat_customers_paginated.sql has been run in Supabase.`);
    const payload = normalizeRpcPayload(data);
    res.json({
      success: true,
      page: Number(payload.page ?? params.p_page),
      pageSize: Number(payload.pageSize ?? params.p_page_size),
      totalCount: Number(payload.totalCount ?? 0),
      totalPages: Number(payload.totalPages ?? 0),
      summary: payload.summary || {},
      referenceDate: payload.referenceDate || null,
      targetDate: payload.targetDate || null,
      data: Array.isArray(payload.data) ? payload.data : []
    });
  } catch (err) {
    if (req.aborted) return;
    logServerError("repeat-customers/orders", err);
    res.status(500).json({ success: false, error: err.message });
  }
});

app.post("/api/repeat-customers/assign-ticket", requireAuth, async (req, res) => {
  try {
    const orderIds = normalizeRepeatOrderIdList(req.body);
    const data = await assignTickets({ ...REPEAT_CUSTOMER_ASSIGNMENT_CONFIG, ids: orderIds, req, view: "REPEAT_CUSTOMERS" });
    if (!data.length) {
      return res.status(409).json({ success: false, error: "This ticket is already assigned to another agent." });
    }
    if (data.length !== orderIds.length) {
      return res.status(409).json({ success: false, error: "One or more tickets were already assigned." });
    }
    res.json({ success: true, updated: data.length, data });
  } catch (err) {
    logServerError("repeat-customers/assign-ticket", err);
    res.status(err.statusCode || 500).json({ success: false, error: err.message });
  }
});

app.post("/api/repeat-customers/unassign-ticket", requireAuth, async (req, res) => {
  try {
    const orderIds = normalizeRepeatOrderIdList(req.body);
    const data = await clearTickets({ ...REPEAT_CUSTOMER_ASSIGNMENT_CONFIG, ids: orderIds, req });
    if (!data.length) {
      return res.status(409).json({ success: false, error: "This ticket is not assigned to you." });
    }
    if (data.length !== orderIds.length && !isAdminClaimOwner(req)) {
      return res.status(409).json({ success: false, error: "One or more tickets are not assigned to you." });
    }
    res.json({ success: true, updated: data.length, data });
  } catch (err) {
    logServerError("repeat-customers/unassign-ticket", err);
    res.status(err.statusCode || 500).json({ success: false, error: err.message });
  }
});

app.post("/api/repeat-customers/save", requireAuth, async (req, res) => {
  try {
    if (!canAbcWorkspaceAccess(req)) {
      return res.status(403).json({ success: false, error: "Workspace edit access required" });
    }

    const orderIdClean = cleanText(req.body?.order_id_clean || req.body?.orderIdClean);
    const remark = normalizeAllowed(req.body?.remark, ["", "RECEIVED", "NOT_RECEIVED", "HOLD"], "");
    const orderStatus = normalizeAllowed(req.body?.order_status || req.body?.orderStatus, ["", "ORDER_PLACED", "ORDER_NOT_PLACED"], "");
    const reason = cleanText(req.body?.reason);
    const notes = cleanText(req.body?.notes);

    if (!orderIdClean) {
      return res.status(400).json({ success: false, error: "order_id_clean missing" });
    }
    if (!remark) {
      return res.status(400).json({ success: false, error: "Valid call outcome is required (RECEIVED, NOT_RECEIVED, or HOLD)" });
    }
    if (remark === "RECEIVED" && !orderStatus) {
      return res.status(400).json({ success: false, error: "Re-order status is required for RECEIVED" });
    }
    if (remark === "RECEIVED" && !reason) {
      return res.status(400).json({ success: false, error: "Reason is required for RECEIVED" });
    }
    if ((remark === "NOT_RECEIVED" || remark === "HOLD") && !notes) {
      return res.status(400).json({ success: false, error: `Call notes are required for ${remark}` });
    }

    // Claim-before-save ownership check (belt and braces — the RPC enforces it too).
    const { data: row, error: fetchError } = await supabase
      .from("master_orders")
      .select("repeat_customer_assigned_to_user_id")
      .eq("order_id_clean", orderIdClean)
      .maybeSingle();
    if (fetchError) throw fetchError;
    if (!row?.repeat_customer_assigned_to_user_id) {
      return res.status(409).json({ success: false, error: "Assign this ticket to yourself before saving." });
    }
    if (String(row.repeat_customer_assigned_to_user_id) !== String(req.user.id || "")) {
      return res.status(409).json({ success: false, error: "This ticket is assigned to another agent." });
    }

    const { data, error } = await supabase.rpc("save_repeat_customer_case", {
      p_order_id_clean: orderIdClean,
      p_agent_name: req.user.employeeName || null,
      p_agent_user_id: req.user.id || null,
      p_agent_role: req.user.userRole || null,
      p_remark: remark,
      p_order_status: remark === "RECEIVED" ? orderStatus : null,
      p_reason: remark === "RECEIVED" ? reason : null,
      p_notes: remark === "NOT_RECEIVED" || remark === "HOLD" ? notes : null,
      p_action_id: crypto.randomUUID()
    });

    if (error) throw error;
    res.json({ success: true, data });
  } catch (err) {
    logServerError("repeat-customers/save", err);
    res.status(err.statusCode || 500).json({ success: false, error: err.message });
  }
});

app.post("/api/repeat-customers/delete", requireAuth, requireRemarkDeleteAccess, async (req, res) => {
  try {
    const orderIdClean = cleanText(req.body?.order_id_clean || req.body?.orderIdClean);
    if (!orderIdClean) {
      return res.status(400).json({ success: false, error: "order_id_clean missing" });
    }

    const { data, error } = await supabase.rpc("delete_repeat_customer_case", {
      p_order_id_clean: orderIdClean,
      p_agent_user_id: req.user.id || null,
      p_agent_name: req.user.employeeName || null
    });

    if (error) throw error;
    res.json({ success: true, data });
  } catch (err) {
    logServerError("repeat-customers/delete", err);
    res.status(err.statusCode || 500).json({ success: false, error: err.message });
  }
});

app.get("/api/cod-confirmation/orders", requireAuth, requireCodWorkspaceAccess, async (req, res) => {
  const rawRequestSource = String(req.get("x-cod-request-source") || req.query.requestSource || "unknown").slice(0, 80);
  const requestSource = /^(initial|search|live-search|enter-search|pagination|refresh|save|retry-save|delete|assignment|bulk-assignment|filter:[a-z-]+|sort|empty-page-fallback)$/.test(rawRequestSource)
    ? rawRequestSource
    : "other";
  try {
    const params = codQueryParams(req.query, undefined, req.user);
    const cacheKey = buildCodOrdersCacheKey(req.user, params);
    const canUseCache = String(req.query.refresh || "") !== "1";
    const result = await getCachedCodOrdersResponse({
      cacheKey,
      canUseCache,
      req,
      loader: signal => executeCodRpc(params, { req, source: requestSource, signal })
    });
    if (req.aborted) return;
    const payload = result.value;
    logCodEvent({
      event: "cod_request_finish",
      timestamp: new Date().toISOString(),
      source: requestSource,
      cache_hit: result.cacheHit,
      coalesced_in_flight: result.coalesced,
      params: summarizeCodRpcParams(params)
    });
    res.json({
      success: true,
      page: Number(payload.page ?? params.p_page),
      pageSize: Number(payload.pageSize ?? params.p_page_size),
      totalCount: Number(payload.totalCount ?? 0),
      totalPages: Number(payload.totalPages ?? 0),
      summary: payload.summary || {},
      data: Array.isArray(payload.data) ? payload.data : []
    });
  } catch (err) {
    if (req.aborted || err?.name === "AbortError") return;
    logServerError("cod-confirmation/orders", err);
    res.status(500).json({ success: false, error: err.message });
  }
});

app.get("/api/cod-confirmation/export", requireAuth, requireCodWorkspaceAccess, async (req, res) => {
  const view = normalizeAllowed(req.query.view, ["CONFIRMATION", "RETRY", "CONVERSION"], "CONFIRMATION");
  const rpcAbortController = new AbortController();
  const abortRpc = () => rpcAbortController.abort();
  req.once("aborted", abortRpc);
  try {
    const stamp = new Date().toISOString().slice(0, 10);
    const pageSize = 1000;
    let pageNo = 1;
    res.setHeader("Content-Type", "text/csv; charset=utf-8");
    const fileLabel = view === "RETRY" ? "Cancelled_Retry" : view === "CONVERSION" ? "RTO_Conversion" : "Confirmation";
    res.setHeader("Content-Disposition", `attachment; filename="COD_${fileLabel}_${stamp}.csv"`);
    res.write("\uFEFF" + (view === "RETRY"
      ? ["Order ID", "Original COD Remark", "Converted", "Converted Shopify Order ID", "Retry Remarks", "Retry Note", "Updated By", "Updated At"]
      : view === "CONVERSION"
        ? ["Order ID", "Order Date", "Customer Name", "Phone", "Payment Method", "Current Status", "RTO Remark", "RTO Note", "RTO Converted By", "RTO Converted At"]
      : ["Order ID", "Order Date", "Customer Name", "Phone", "Payment Method", "Courier", "AWB", "Current Status", "COD Remark", "COD Note", "COD Confirmed By", "COD Confirmed At", "C2P Converted", "New Order Created", "New Order ID", "Updated By", "Updated At"]
    ).map(csvEscape).join(",") + "\r\n");

    while (pageNo <= 1000) {
      const params = codQueryParams({ ...req.query, page: pageNo }, pageSize, req.user);
      const payload = await executeCodRpc(params, {
        req,
        source: "export",
        signal: rpcAbortController.signal
      });
      const rows = Array.isArray(payload.data) ? payload.data : [];
      for (const row of rows) res.write(codCsvLine(row, view));
      if (rows.length < pageSize) break;
      pageNo++;
    }
    res.end();
  } catch (err) {
    if (req.aborted || err?.name === "AbortError") return;
    logServerError("cod-confirmation/export", err);
    if (!res.headersSent) res.status(500).json({ success: false, error: err.message });
    else res.end();
  } finally {
    req.off("aborted", abortRpc);
  }
});

app.post("/api/cod-confirmation/assign-ticket", requireAuth, async (req, res) => {
  try {
    const orderIds = normalizeOrderIdList(req.body);
    const workspaceView = normalizeAllowed(req.body?.workspace_view, ["COD_CONFIRMATION", "COD_RTO_CONVERSION", "COD_CANCELLED_RETRY"], "COD_CONFIRMATION");
    const data = await updateCodAssignment({ orderIds, req, workspaceView });
    if (!data.length) {
      return res.status(409).json({ success: false, error: "This ticket is already assigned to another agent." });
    }
    if (data.length !== orderIds.length) {
      return res.status(409).json({ success: false, error: "One or more tickets were already assigned." });
    }
    clearCodOrdersCache();
    res.json({ success: true, updated: data.length, data });
  } catch (err) {
    logServerError("cod-confirmation/assign-ticket", err);
    res.status(err.statusCode || 500).json({ success: false, error: err.message });
  }
});

app.post("/api/cod-confirmation/unassign-ticket", requireAuth, async (req, res) => {
  try {
    const orderIds = normalizeOrderIdList(req.body);
    const data = await clearCodAssignment({ orderIds, req });
    if (!data.length) {
      return res.status(409).json({ success: false, error: "This ticket is not assigned to you." });
    }
    if (data.length !== orderIds.length && !isAdminClaimOwner(req)) {
      return res.status(409).json({ success: false, error: "One or more tickets are not assigned to you." });
    }
    clearCodOrdersCache();
    res.json({ success: true, updated: data.length, data });
  } catch (err) {
    logServerError("cod-confirmation/unassign-ticket", err);
    res.status(err.statusCode || 500).json({ success: false, error: err.message });
  }
});

app.post("/api/cod-confirmation/save", requireAuth, async (req, res) => {
  try {
    if (!canCodWorkspaceAccess(req)) return res.status(403).json({ success: false, error: "Workspace access required" });
    const orderId = cleanText(req.body?.order_id_clean);
    const workspaceView = normalizeAllowed(req.body?.workspace_view, ["COD_CONFIRMATION", "COD_RTO_CONVERSION"], "COD_CONFIRMATION");
    const remark = workspaceView === "COD_RTO_CONVERSION"
      ? normalizeAllowed(req.body?.cod_confirm_remark, COD_RTO_CONVERSION_REMARKS, "")
      : normalizeAllowed(req.body?.cod_confirm_remark, COD_CONFIRM_REMARKS, "");
    const note = cleanText(req.body?.cod_confirm_note);
    const c2pConverted = workspaceView === "COD_RTO_CONVERSION"
      ? ""
      : normalizeAllowed(req.body?.c2p_converted, ["", "YES", "NO"], "");
    const c2pNewOrderCreated = workspaceView === "COD_RTO_CONVERSION"
      ? ""
      : normalizeAllowed(req.body?.c2p_new_order_created, ["", "YES", "NO"], "");
    const c2pOrderId = workspaceView === "COD_RTO_CONVERSION"
      ? ""
      : cleanText(req.body?.c2p_shopify_order_id);
    if (!orderId) return res.status(400).json({ success: false, error: "order_id_clean missing" });
    if (!remark) return res.status(400).json({ success: false, error: "Valid COD confirmation remark is required" });
    if (workspaceView === "COD_CONFIRMATION") {
      if (c2pConverted === "YES" && !c2pNewOrderCreated) {
        return res.status(400).json({ success: false, error: "New Order Created YES/NO is required when C2P Converted is YES" });
      }
      if (c2pConverted === "YES" && c2pNewOrderCreated === "YES" && !c2pOrderId) {
        return res.status(400).json({ success: false, error: "Order ID is required when New Order Created is YES" });
      }
    }

    const now = new Date().toISOString();
    const shouldSetConfirmedMeta = workspaceView === "COD_CONFIRMATION" && remark === "COD CONFIRMED";
    const submitted = workspaceView === "COD_RTO_CONVERSION"
      ? {
          cod_confirm_remark: remark,
          cod_confirm_note: note,
          cod_rto_converted_by: req.user.employeeName || null,
          cod_rto_converted_at: now
        }
      : {
          cod_confirm_remark: remark,
          cod_confirm_note: note,
          c2p_converted: c2pConverted || null,
          c2p_new_order_created: c2pConverted === "YES" ? c2pNewOrderCreated : null,
          c2p_shopify_order_id: c2pConverted === "YES" && c2pNewOrderCreated === "YES" ? c2pOrderId : null
        };
    const result = await saveCodFields({
      orderId,
      fields: workspaceView === "COD_RTO_CONVERSION" ? COD_RTO_CONVERSION_FIELDS : COD_CONFIRM_FIELDS,
      submitted,
      systemPatch: workspaceView === "COD_RTO_CONVERSION"
        ? {
            ...submitted,
            cod_rto_converted_by: req.user.employeeName || null,
            cod_rto_converted_at: now,
            cod_confirm_agent_name: req.user.employeeName || null,
            cod_confirm_agent_user_id: req.user.id || null,
            cod_confirm_updated_at: now
          }
        : {
            ...submitted,
            ...(shouldSetConfirmedMeta ? {
              cod_confirmed_by: req.user.employeeName || null,
              cod_confirmed_user_id: req.user.id || null,
              cod_confirmed_at: now
            } : {}),
            cod_confirm_agent_name: req.user.employeeName || null,
            cod_confirm_agent_user_id: req.user.id || null,
            cod_confirm_updated_at: now
          },
      req,
      queueType: workspaceView
    });
    clearCodOrdersCache();
    res.json({ success: true, ...result });
  } catch (err) {
    logServerError("cod-confirmation/save", err);
    res.status(err.statusCode || 500).json({ success: false, error: err.message });
  }
});

app.post("/api/cod-confirmation/retry-save", requireAuth, async (req, res) => {
  try {
    if (!canCodWorkspaceAccess(req)) return res.status(403).json({ success: false, error: "Workspace access required" });
    const orderId = cleanText(req.body?.order_id_clean);
    const converted = normalizeAllowed(req.body?.cancelled_retry_converted, ["YES", "NO"], "");
    const retryRemark = normalizeAllowed(req.body?.cancelled_retry_remark, CANCELLED_RETRY_REMARKS, "");
    const retryNote = cleanText(req.body?.cancelled_retry_note);
    const convertedOrderId = cleanText(req.body?.cancelled_retry_order_id);
    if (!orderId) return res.status(400).json({ success: false, error: "order_id_clean missing" });
    if (!converted) return res.status(400).json({ success: false, error: "Converted YES/NO is required" });
    if (converted === "YES" && !convertedOrderId) {
      return res.status(400).json({ success: false, error: "Converted Shopify Order ID is required when Converted is YES" });
    }

    const now = new Date().toISOString();
    const submitted = {
      cancelled_retry_converted: converted,
      cancelled_retry_remark: retryRemark,
      cancelled_retry_note: retryNote,
      cancelled_retry_order_id: convertedOrderId
    };
    const result = await saveCodFields({
      orderId,
      fields: CANCELLED_RETRY_FIELDS,
      submitted,
      systemPatch: {
        ...submitted,
        cancelled_retry_agent_name: req.user.employeeName || null,
        cancelled_retry_agent_user_id: req.user.id || null,
        cancelled_retry_updated_at: now
      },
      req,
      queueType: "COD_CONFIRMATION"
    });
    clearCodOrdersCache();
    res.json({ success: true, ...result });
  } catch (err) {
    logServerError("cod-confirmation/retry-save", err);
    res.status(err.statusCode || 500).json({ success: false, error: err.message });
  }
});

app.post("/api/cod-confirmation/delete", requireAuth, requireRemarkDeleteAccess, async (req, res) => {
  try {
    const orderId = cleanText(req.body?.order_id_clean);
    const workspaceView = normalizeAllowed(
      req.body?.workspace_view,
      ["COD_CONFIRMATION", "COD_RTO_CONVERSION", "COD_CANCELLED_RETRY"],
      "COD_CONFIRMATION"
    );
    if (!orderId) return res.status(400).json({ success: false, error: "order_id_clean missing" });

    let fields = [];
    let systemPatch = {};

    if (workspaceView === "COD_CANCELLED_RETRY") {
      fields = [
        "cancelled_retry_converted",
        "cancelled_retry_remark",
        "cancelled_retry_note",
        "cancelled_retry_order_id",
        "cancelled_retry_agent_name",
        "cancelled_retry_agent_user_id",
        "cancelled_retry_updated_at"
      ];
      systemPatch = {
        cancelled_retry_converted: null,
        cancelled_retry_remark: null,
        cancelled_retry_note: null,
        cancelled_retry_order_id: null,
        cancelled_retry_agent_name: null,
        cancelled_retry_agent_user_id: null,
        cancelled_retry_updated_at: null
      };
    } else if (workspaceView === "COD_RTO_CONVERSION") {
      fields = [
        "cod_confirm_remark",
        "cod_confirm_note",
        "cod_rto_converted_by",
        "cod_rto_converted_at",
        "cod_confirm_agent_name",
        "cod_confirm_agent_user_id",
        "cod_confirm_updated_at"
      ];
      systemPatch = {
        cod_confirm_remark: null,
        cod_confirm_note: null,
        cod_rto_converted_by: null,
        cod_rto_converted_at: null,
        cod_confirm_agent_name: null,
        cod_confirm_agent_user_id: null,
        cod_confirm_updated_at: null
      };
    } else {
      fields = [
        "cod_confirm_remark",
        "cod_confirm_note",
        "cod_confirmed_by",
        "cod_confirmed_user_id",
        "cod_confirmed_at",
        "c2p_converted",
        "c2p_new_order_created",
        "c2p_shopify_order_id",
        "cod_confirm_agent_name",
        "cod_confirm_agent_user_id",
        "cod_confirm_updated_at"
      ];
      systemPatch = {
        cod_confirm_remark: null,
        cod_confirm_note: null,
        cod_confirmed_by: null,
        cod_confirmed_user_id: null,
        cod_confirmed_at: null,
        c2p_converted: null,
        c2p_new_order_created: null,
        c2p_shopify_order_id: null,
        cod_confirm_agent_name: null,
        cod_confirm_agent_user_id: null,
        cod_confirm_updated_at: null
      };
    }

    const result = await deleteCodFields({
      orderId,
      fields,
      systemPatch,
      req,
      queueType: workspaceView
    });
    scheduleReportFactsRefresh("cod-delete", { orderIds: [orderId] });
    clearCodOrdersCache();
    res.json({ success: true, ...result });
  } catch (err) {
    logServerError("cod-confirmation/delete", err);
    res.status(err.statusCode || 500).json({ success: false, error: err.message });
  }
});

app.get("/api/ops-workspace/orders", requireAuth, requireOpsWorkspaceAccess, async (req, res) => {
  try {
    const page = Math.max(parseInt(req.query.page, 10) || 1, 1);
    const requestedPageSize = parseInt(req.query.pageSize, 10) || 50;
    const pageSize = Math.min(Math.max(requestedPageSize, 1), 100);
    const includeFilters = req.query.includeFilters !== "0";
    const cancelled = normalizeAllowed(req.query.cancelled, ["ALL", "YES", "NO"], "ALL");
    const allowedActionMarks = ["QUICK_DISPATCHED", "NOT_QUICK_DISPATCHED", "MANUALLY_CANCELLED", "PUNCH", "NOT_PUNCH"];
    const actionMarkRaw = toFilterArray(req.query.actionMark);
    const p_action_marks = actionMarkRaw
      ? actionMarkRaw.map(v => v.toUpperCase()).filter(v => allowedActionMarks.includes(v))
      : null;
    const awbFilter = normalizeAllowed(req.query.awbFilter, ["ALL", "AWB_NOT_GENERATED", "AWB_GENERATED"], "ALL");
    const fulfillmentFilter = normalizeAllowed(req.query.fulfillmentFilter, ["ALL", "UNFULFILLED", "FULFILLED"], "ALL");

    const rpcParams = {
      p_search: String(req.query.search || "").trim(),
      p_date_from: parseIsoDateParam(req.query.dateFrom),
      p_date_to: parseIsoDateParam(req.query.dateTo),
      p_awb_filter: awbFilter,
      p_fulfillment_filter: fulfillmentFilter,
      p_fulfillment_statuses: toFilterArray(req.query.fulfillmentStatuses),
      p_financial_statuses: toFilterArray(req.query.financialStatuses),
      p_cancelled: cancelled,
      p_payment_methods: toFilterArray(req.query.paymentMethods),
      p_courier_names: toFilterArray(req.query.courierNames),
      p_courier_statuses: toFilterArray(req.query.courierStatuses),
      p_action_marks: p_action_marks,
      p_include_filters: includeFilters,
      p_current_user_id: req.user?.id || null,
      p_current_user_role: req.user?.userRole || null,
      p_page: page,
      p_page_size: pageSize,
      p_sort_dir: parseSortDir(req.query.sortDir)
    };

    const { data, error } = await supabase.rpc("get_ops_workspace_orders_paginated", rpcParams);
    if (error) {
      throw new Error(`${error.message}. Ensure sql/get_ops_workspace_orders_paginated.sql has been run in Supabase.`);
    }

    const payload = normalizeRpcPayload(data);
    res.json({
      success: true,
      page: Number(payload.page ?? page),
      pageSize: Number(payload.pageSize ?? pageSize),
      totalCount: Number(payload.totalCount ?? 0),
      totalPages: Number(payload.totalPages ?? 0),
      summary: payload.summary || {},
      filters: payload.filters || {},
      data: Array.isArray(payload.data) ? payload.data : []
    });
  } catch (err) {
    logServerError("ops-workspace/orders", err);
    res.status(500).json({ success: false, error: err.message });
  }
});

function opsWorkspaceCsvLine(row) {
  const awbCell = row.awb ? `="${String(row.awb).replace(/"/g, "")}"` : "";
  return [
    csvEscape(row.order_id || row.order_id_clean || ""),
    csvEscape(row.order_date || ""),
    csvEscape(row.payment_method || ""),
    csvEscape(awbCell),
    csvEscape(row.ops_notes || row.ops_remarks || "")
  ].join(",") + "\r\n";
}

function normalizeOpsImportHeader(value) {
  return String(value || "")
    .trim()
    .toLowerCase()
    .replace(/[\s_-]+/g, "");
}

function normalizeOpsImportOrderId(value) {
  return String(value || "").replace(/#/g, "").trim();
}

function parseOpsImportCsv(filePath) {
  return new Promise((resolve, reject) => {
    const rows = [];
    fs.createReadStream(filePath)
      .pipe(csv({
        mapHeaders: ({ header }) => String(header || "").replace(/^\uFEFF/, "").trim()
      }))
      .on("data", row => rows.push(row))
      .on("error", reject)
      .on("end", () => resolve(rows));
  });
}

function readOpsImportCell(row, candidates) {
  const lookup = new Map(
    Object.entries(row || {}).map(([key, value]) => [normalizeOpsImportHeader(key), value])
  );
  for (const candidate of candidates) {
    const value = lookup.get(normalizeOpsImportHeader(candidate));
    if (value !== undefined) return value;
  }
  return "";
}

function normalizeOpsImportStatus(value) {
  const normalized = String(value || "")
    .trim()
    .toUpperCase()
    .replace(/[\s_-]+/g, " ");

  if (!normalized) return "";
  if (normalized.includes("PUNCH")) {
    return normalized.includes("NOT") ? "NOT PUNCHED" : "PUNCHED";
  }
  if (normalized.includes("DISPATCH")) {
    return normalized.includes("NOT") ? "NOT DISPATCHED" : "DISPATCHED";
  }
  return normalized;
}

function appendImportNote(text) {
  return String(text || "").trim();
}

function normalizeEmployeeNameKey(value) {
  return String(value || "").trim().toLowerCase();
}

app.get("/api/ops-workspace/export", requireAuth, requireOpsWorkspaceAccess, async (req, res) => {
  try {
    const cancelled = normalizeAllowed(req.query.cancelled, ["ALL", "YES", "NO"], "ALL");
    const allowedActionMarks = ["QUICK_DISPATCHED", "NOT_QUICK_DISPATCHED", "MANUALLY_CANCELLED", "PUNCH", "NOT_PUNCH"];
    const actionMarkRaw = toFilterArray(req.query.actionMark);
    const p_action_marks = actionMarkRaw
      ? actionMarkRaw.map(v => v.toUpperCase()).filter(v => allowedActionMarks.includes(v))
      : null;
    const awbFilter = normalizeAllowed(req.query.awbFilter, ["ALL", "AWB_NOT_GENERATED", "AWB_GENERATED"], "ALL");
    const fulfillmentFilter = normalizeAllowed(req.query.fulfillmentFilter, ["ALL", "UNFULFILLED", "FULFILLED"], "ALL");
    const pageSize = 100;
    let pageNo = 1;
    let exported = 0;

    res.setHeader("Content-Type", "text/csv; charset=utf-8");
    res.setHeader("Content-Disposition", `attachment; filename="OPS_Workspace_Export_${new Date().toISOString().slice(0, 10)}.csv"`);
    res.write("\uFEFF" + ["Order ID", "Order Date", "Payment Method", "AWB Number", "Remarks"].map(csvEscape).join(",") + "\r\n");

    while (pageNo <= 1000) {
      const { data, error } = await supabase.rpc("get_ops_workspace_orders_paginated", {
        p_search: String(req.query.search || "").trim(),
        p_date_from: parseIsoDateParam(req.query.dateFrom),
        p_date_to: parseIsoDateParam(req.query.dateTo),
        p_awb_filter: awbFilter,
        p_fulfillment_filter: fulfillmentFilter,
        p_fulfillment_statuses: toFilterArray(req.query.fulfillmentStatuses),
        p_financial_statuses: toFilterArray(req.query.financialStatuses),
        p_cancelled: cancelled,
        p_payment_methods: toFilterArray(req.query.paymentMethods),
        p_courier_names: toFilterArray(req.query.courierNames),
        p_courier_statuses: toFilterArray(req.query.courierStatuses),
        p_action_marks: p_action_marks,
        p_include_filters: false,
        p_current_user_id: req.user?.id || null,
        p_current_user_role: req.user?.userRole || null,
        p_page: pageNo,
        p_page_size: pageSize,
        p_sort_dir: parseSortDir(req.query.sortDir)
      });
      if (error) throw error;

      const payload = normalizeRpcPayload(data);
      const rows = Array.isArray(payload.data) ? payload.data : [];
      for (const row of rows) {
        res.write(opsWorkspaceCsvLine(row));
        exported++;
      }
      if (rows.length < pageSize) break;
      pageNo++;
    }

    res.end();
    console.log(`[ops-workspace/export] exported=${exported}`);
  } catch (err) {
    logServerError("ops-workspace/export", err);
    if (!res.headersSent) {
      res.status(500).json({ success: false, error: err.message });
    } else {
      res.end();
    }
  }
});

app.get("/api/ops-workspace/import-template", requireAuth, requireOpsWorkspaceAccess, async (req, res) => {
  try {
    const headers = [
      "Order ID",
      "Punch Status",
      "Punch Agent Name",
      "Punch Remarks",
      "Quick Dispatch Status",
      "Quick Dispatch Agent Name",
      "Quick Dispatch Remarks"
    ];
    res.setHeader("Content-Type", "text/csv; charset=utf-8");
    res.setHeader("Content-Disposition", `attachment; filename="OPS_Import_Template_${new Date().toISOString().slice(0, 10)}.csv"`);
    res.end("\uFEFF" + headers.map(csvEscape).join(",") + "\r\n");
  } catch (err) {
    logServerError("ops-workspace/import-template", err);
    res.status(500).json({ success: false, error: err.message });
  }
});

app.post("/api/ops-workspace/import", requireAuth, requireOpsWorkspaceAccess, upload.single("csvFile"), async (req, res) => {
  const uploadedPath = req.file?.path || null;
  try {
    const role = req.user?.userRole;
    const canWrite = hasPermission(req.user, "opsWorkspaceAccess");
    if (!canWrite) {
      return res.status(403).json({ success: false, error: "Not allowed to import OPS CSV" });
    }

    if (!uploadedPath) {
      return res.status(400).json({ success: false, error: "CSV file is required" });
    }

    const csvRows = await parseOpsImportCsv(uploadedPath);
    if (!Array.isArray(csvRows) || csvRows.length === 0) {
      return res.status(400).json({ success: false, error: "CSV file is empty" });
    }
    if (csvRows.length > 1000) {
      return res.status(400).json({ success: false, error: "Too many rows in one import (max 1000)" });
    }

    const now = new Date().toISOString();
    const normalizedRows = csvRows.map((row, index) => {
      const orderId = normalizeOpsImportOrderId(readOpsImportCell(row, ["Order ID", "order_id", "orderId", "OrderID"]));
      const genericStatus = normalizeOpsImportStatus(readOpsImportCell(row, ["Status", "status", "Action", "action", "dispatch_status", "dispatchStatus", "ops_status", "opsStatus"]));
      const genericAgentName = String(readOpsImportCell(row, ["Agent Name", "agent_name", "agentName", "Assigned By", "assigned_by", "name"]) || "").trim();
      const genericRemarks = appendImportNote(readOpsImportCell(row, ["Remarks", "remarks", "Remark", "remark", "Notes", "notes", "Note", "note"]));

      let quickDispatchStatus = normalizeOpsImportStatus(readOpsImportCell(row, ["Quick Dispatch Status", "quick_dispatch_status", "quickDispatchStatus", "dispatch_status", "dispatchStatus"]));
      let quickDispatchByName = String(readOpsImportCell(row, ["Quick Dispatch Agent Name", "quick_dispatch_by_name", "quickDispatchByName", "dispatched_by_name", "dispatchedByName", "Agent Name", "agent_name", "agentName"]) || "").trim();
      let quickDispatchRemarks = appendImportNote(readOpsImportCell(row, ["Quick Dispatch Remarks", "quick_dispatch_remarks", "quickDispatchRemarks", "Remarks", "remarks", "Remark", "remark", "Notes", "notes", "Note", "note"]));

      let punchStatus = normalizeOpsImportStatus(readOpsImportCell(row, ["Punch Status", "punch_status", "punchStatus"]));
      let punchedByName = String(readOpsImportCell(row, ["Punch Agent Name", "punched_by_name", "punchedByName", "punch_by_name", "punchByName", "Agent Name", "agent_name", "agentName"]) || "").trim();
      let punchRemarks = appendImportNote(readOpsImportCell(row, ["Punch Remarks", "punch_remarks", "punchRemarks", "Remarks", "remarks", "Remark", "remark", "Notes", "notes", "Note", "note"]));

      if (!quickDispatchStatus && ["DISPATCHED", "NOT DISPATCHED"].includes(genericStatus)) {
        quickDispatchStatus = genericStatus;
      }
      if (!punchStatus && ["PUNCHED", "NOT PUNCHED"].includes(genericStatus)) {
        punchStatus = genericStatus;
      }

      if (!quickDispatchByName && quickDispatchStatus) {
        quickDispatchByName = genericAgentName;
      }
      if (!punchedByName && punchStatus) {
        punchedByName = genericAgentName;
      }
      if (!quickDispatchRemarks && quickDispatchStatus) {
        quickDispatchRemarks = genericRemarks;
      }
      if (!punchRemarks && punchStatus) {
        punchRemarks = genericRemarks;
      }

      return {
        index,
        orderId,
        quickDispatchStatus,
        quickDispatchByName,
        quickDispatchRemarks,
        punchStatus,
        punchedByName,
        punchRemarks
      };
    });

    const { data: employeeRows, error: employeeError } = await supabase
      .from("employee_users")
      .select("id, employee_name")
      .eq("is_active", true);
    if (employeeError) throw employeeError;

    const employeeByName = new Map(
      (employeeRows || []).map(row => [normalizeEmployeeNameKey(row.employee_name), row])
    );

    const invalidRows = normalizedRows.flatMap(row => {
      const reasons = [];
      const badPunch = row.punchStatus && !["PUNCHED", "NOT PUNCHED"].includes(row.punchStatus);
      const badDispatch = row.quickDispatchStatus && !["DISPATCHED", "NOT DISPATCHED"].includes(row.quickDispatchStatus);

      if (!row.orderId) reasons.push("Missing order ID");
      if (badPunch) reasons.push("Punch status must be PUNCHED or NOT PUNCHED");
      if (badDispatch) reasons.push("Quick dispatch status must be DISPATCHED or NOT DISPATCHED");
      if (row.punchStatus && !row.punchedByName) {
        reasons.push("Punch agent name is required");
      }
      if (row.quickDispatchStatus && !row.quickDispatchByName) {
        reasons.push("Quick dispatch agent name is required");
      }
      if (row.punchedByName && !employeeByName.has(normalizeEmployeeNameKey(row.punchedByName))) {
        reasons.push("User not matching");
      }
      if (row.quickDispatchByName && !employeeByName.has(normalizeEmployeeNameKey(row.quickDispatchByName))) {
        reasons.push("User not matching");
      }

      return reasons.length ? [{
        row: row.index + 1,
        orderId: row.orderId,
        punchStatus: row.punchStatus,
        quickDispatchStatus: row.quickDispatchStatus,
        reasons: [...new Set(reasons)]
      }] : [];
    });
    if (invalidRows.length) {
      const hasUserMismatch = invalidRows.some(row => row.reasons.includes("User not matching"));
      const hasMissingAgentName = invalidRows.some(row =>
        row.reasons.includes("Punch agent name is required") ||
        row.reasons.includes("Quick dispatch agent name is required")
      );

      let error = "CSV contains invalid or missing values";
      if (hasUserMismatch) {
        error = "User not matching";
      } else if (hasMissingAgentName) {
        error = "Agent name is required when status is provided";
      }

      return res.status(400).json({ success: false, error, invalidRows });
    }

    const uniqueOrderIds = [...new Set(normalizedRows.map(row => row.orderId))];
    const { data: existingRows, error: fetchError } = await supabase
      .from("master_orders")
      .select("order_id_clean, ops_assigned_to_user_id, punch_status, punched_by_user_id, quick_dispatch_status, quick_dispatch_by_user_id")
      .in("order_id_clean", uniqueOrderIds);
    if (fetchError) throw fetchError;

    const existingById = new Map((existingRows || []).map(row => [String(row.order_id_clean || ""), row]));
    const missingOrders = normalizedRows.filter(row => !existingById.has(row.orderId)).map(row => row.orderId);

    const patchesByOrderId = new Map();
    const skippedRows = [];
    for (const row of normalizedRows) {
      const existing = existingById.get(row.orderId);
      if (!existing) {
        skippedRows.push({ row: row.index + 1, orderId: row.orderId, reason: "Order not found" });
        continue;
      }

      const patch = {
        order_id_clean: row.orderId,
        updated_at: now,
        last_action_by: req.user.employeeName || null,
        last_action_at: now
      };
      let changed = false;

      if (row.punchStatus) {
        changed = true;
        if (row.punchStatus === "PUNCHED") {
          patch.punch_status = "PUNCHED";
          patch.punched_at = now;
          patch.punched_by_name = row.punchedByName || null;
          patch.punched_by_user_id = employeeByName.get(normalizeEmployeeNameKey(row.punchedByName))?.id || null;
          patch.ops_assigned_to_user_id = null;
          patch.ops_assigned_to_name = null;
          patch.ops_assigned_at = null;
        } else if (row.punchStatus === "NOT PUNCHED") {
          patch.punch_status = null;
          patch.punched_at = null;
          patch.punched_by_name = null;
          patch.punched_by_user_id = null;
          patch.punch_remarks = null;
        }
      }

      if (row.punchRemarks) {
        changed = true;
        patch.punch_remarks = row.punchRemarks;
      }

      if (row.quickDispatchStatus) {
        changed = true;
        if (row.quickDispatchStatus === "DISPATCHED") {
          patch.quick_dispatch_status = "DISPATCHED";
          patch.quick_dispatch_at = now;
          patch.quick_dispatch_by_name = row.quickDispatchByName || null;
          patch.quick_dispatch_by_user_id = employeeByName.get(normalizeEmployeeNameKey(row.quickDispatchByName))?.id || null;
          patch.ops_assigned_to_user_id = null;
          patch.ops_assigned_to_name = null;
          patch.ops_assigned_at = null;
        } else if (row.quickDispatchStatus === "NOT DISPATCHED") {
          patch.quick_dispatch_status = null;
          patch.quick_dispatch_at = null;
          patch.quick_dispatch_by_name = null;
          patch.quick_dispatch_by_user_id = null;
          patch.quick_dispatch_remarks = null;
        }
      }

      if (row.quickDispatchRemarks) {
        changed = true;
        patch.quick_dispatch_remarks = row.quickDispatchRemarks;
      }

      if (!changed) {
        skippedRows.push({ row: row.index + 1, orderId: row.orderId, reason: "No importable values" });
        continue;
      }

      const mergedPatch = patchesByOrderId.get(row.orderId) || { order_id_clean: row.orderId };
      patchesByOrderId.set(row.orderId, { ...mergedPatch, ...patch });
    }

    const patches = [...patchesByOrderId.values()];
    if (!patches.length) {
      return res.status(400).json({
        success: false,
        error: "No valid rows to import",
        skippedRows,
        missingOrders
      });
    }

    for (let i = 0; i < patches.length; i += 200) {
      const chunk = patches.slice(i, i + 200);
      const { error: upsertError } = await supabase
        .from("master_orders")
        .upsert(chunk, { onConflict: "order_id_clean" });
      if (upsertError) throw upsertError;
    }

    const updatedOrderIds = [...new Set(patches.map(row => row.order_id_clean).filter(Boolean))];
    scheduleReportFactsRefresh("ops-import", { orderIds: updatedOrderIds });

    res.json({
      success: true,
      updated: updatedOrderIds.length,
      skipped: skippedRows.length + missingOrders.length,
      missingOrders,
      skippedRows
    });
  } catch (err) {
    logServerError("ops-workspace/import", err);
    res.status(err.statusCode || 500).json({ success: false, error: err.message });
  } finally {
    if (uploadedPath) {
      fs.promises.unlink(uploadedPath).catch(() => {});
    }
  }
});

// Set or clear an OPS bulk mark (Quick Dispatch / manual Shopify cancel) on the
// selected orders. value=false clears the mark entirely (no record kept).
app.post("/api/ops-workspace/bulk-action", requireAuth, requireOpsWorkspaceAccess, async (req, res) => {
  try {
    const role = req.user?.userRole;
    const canWrite = hasPermission(req.user, "opsWorkspaceAccess");
    if (!canWrite) {
      return res.status(403).json({ success: false, error: "Not allowed to mark orders" });
    }

    const action = String(req.body?.action || "").toUpperCase();
    const value = req.body?.value !== false; // default true (set); false = clear/remove
    const orderIds = Array.isArray(req.body?.orderIds)
      ? [...new Set(req.body.orderIds.map(v => String(v).trim()).filter(Boolean))]
      : [];

    if (!orderIds.length) return res.status(400).json({ success: false, error: "No orders selected" });
    if (orderIds.length > 1000) return res.status(400).json({ success: false, error: "Too many orders in one action (max 1000)" });

    const rows = await fetchOpsAssignmentRows(orderIds);
    if (rows.length !== orderIds.length) {
      return res.status(409).json({ success: false, error: "One or more orders could not be found." });
    }
    const currentUserId = String(req.user.id || "");
    const isAdmin = isAdminClaimOwner(req);
    const requireSetOwnership = () => {
      if (isAdmin) return "";
      const notOwned = rows.find(row => String(row.ops_assigned_to_user_id || "") !== currentUserId);
      return notOwned ? "Assign this ticket to yourself before using OPS actions." : "";
    };
    const requireClearOwnership = ownerField => {
      if (isAdmin) return "";
      const notOwned = rows.find(row => String(row[ownerField] || "") !== currentUserId);
      return notOwned ? "One or more tickets are not assigned to you." : "";
    };

    const now = new Date().toISOString();
    let patch;
    if (action === "QUICK_DISPATCH") {
      const ownershipError = value ? requireSetOwnership() : requireClearOwnership("quick_dispatch_by_user_id");
      if (ownershipError) {
        return res.status(409).json({ success: false, error: ownershipError });
      }
      patch = value
        ? {
            quick_dispatch_status: "DISPATCHED",
            quick_dispatch_at: now,
            quick_dispatch_by_name: req.user.employeeName || null,
            quick_dispatch_by_user_id: req.user.id || null,
            // Clear assignment when the order is completed through OPS.
            ops_assigned_to_user_id: null,
            ops_assigned_to_name: null,
            ops_assigned_at: null
          }
        : {
            quick_dispatch_status: null,
            quick_dispatch_at: null,
            quick_dispatch_by_name: null,
            quick_dispatch_by_user_id: null,
            quick_dispatch_remarks: null
          };
    } else if (action === "PUNCH") {
      const ownershipError = value ? requireSetOwnership() : requireClearOwnership("punched_by_user_id");
      if (ownershipError) {
        return res.status(409).json({ success: false, error: ownershipError });
      }
      patch = value
        ? {
            punch_status: "PUNCHED",
            punched_at: now,
            punched_by_name: req.user.employeeName || null,
            punched_by_user_id: req.user.id || null,
            // Clear assignment when the order is worked.
            ops_assigned_to_user_id: null,
            ops_assigned_to_name: null,
            ops_assigned_at: null
          }
        : {
            punch_status: null,
            punched_at: null,
            punched_by_name: null,
            punched_by_user_id: null,
            punch_remarks: null
          };
    } else if (action === "CANCEL_SHOPIFY") {
      const ownershipError = value ? requireSetOwnership() : requireClearOwnership("ops_assigned_to_user_id");
      if (ownershipError) {
        return res.status(409).json({ success: false, error: ownershipError });
      }
      patch = value
        ? {
            cancelled_manually_at_shopify: true,
            cancelled_manually_at: now,
            ops_assigned_to_user_id: null,
            ops_assigned_to_name: null,
            ops_assigned_at: null
          }
        : { cancelled_manually_at_shopify: false, cancelled_manually_at: null };
    } else {
      return res.status(400).json({ success: false, error: "Unknown action" });
    }

    const { error } = await supabase
      .from("master_orders")
      .update(patch)
      .in("order_id_clean", orderIds);
    if (error) throw error;

    scheduleReportFactsRefresh("ops-bulk-action", { orderIds });

    res.json({ success: true, updated: orderIds.length, action, value });
  } catch (err) {
    logServerError("ops-workspace/bulk-action", err);
    res.status(err.statusCode || 500).json({ success: false, error: err.message });
  }
});

app.post("/api/ops-workspace/assign-ticket", requireAuth, requireOpsWorkspaceAccess, async (req, res) => {
  try {
    const role = req.user?.userRole;
    const canWrite = hasPermission(req.user, "opsWorkspaceAccess");
    if (!canWrite) {
      return res.status(403).json({ success: false, error: "Not allowed to assign orders" });
    }

    const orderIds = normalizeOrderIdList(req.body);
    if (!orderIds.length) return res.status(400).json({ success: false, error: "No orders selected" });
    if (orderIds.length > 1000) return res.status(400).json({ success: false, error: "Too many orders in one action (max 1000)" });

    const rows = await fetchOpsAssignmentRows(orderIds);
    if (rows.length !== orderIds.length) {
      return res.status(404).json({ success: false, error: "One or more tickets could not be found." });
    }
    const blocked = rows.filter(row => row.ops_assigned_to_user_id);
    if (blocked.length) {
      return res.status(409).json({ success: false, error: "One or more tickets are already assigned." });
    }

    const now = new Date().toISOString();
    const { data, error } = await supabase
      .from("master_orders")
      .update({
        ops_assigned_to_user_id: req.user.id || null,
        ops_assigned_to_name: req.user.employeeName || null,
        ops_assigned_at: now
      })
      .in("order_id_clean", orderIds)
      .is("ops_assigned_to_user_id", null)
      .select("order_id_clean, ops_assigned_to_user_id, ops_assigned_to_name, ops_assigned_at");

    if (error) throw error;
    if (!Array.isArray(data) || data.length === 0) {
      return res.status(409).json({ success: false, error: "One or more tickets are already assigned." });
    }
    if (data.length !== orderIds.length) {
      return res.status(409).json({ success: false, error: "One or more tickets are already assigned." });
    }

    res.json({ success: true, updated: data.length, data });
  } catch (err) {
    logServerError("ops-workspace/assign-ticket", err);
    res.status(err.statusCode || 500).json({ success: false, error: err.message });
  }
});

app.post("/api/ops-workspace/unassign-ticket", requireAuth, requireOpsWorkspaceAccess, async (req, res) => {
  try {
    const role = req.user?.userRole;
    const canWrite = hasPermission(req.user, "opsWorkspaceAccess");
    if (!canWrite) {
      return res.status(403).json({ success: false, error: "Not allowed to unassign orders" });
    }

    const orderIds = normalizeOrderIdList(req.body);
    if (!orderIds.length) return res.status(400).json({ success: false, error: "No orders selected" });
    if (orderIds.length > 1000) return res.status(400).json({ success: false, error: "Too many orders in one action (max 1000)" });

    const rows = await fetchOpsAssignmentRows(orderIds);
    if (rows.length !== orderIds.length) {
      return res.status(404).json({ success: false, error: "One or more tickets could not be found." });
    }
    if (!isAdminClaimOwner(req)) {
      const blocked = rows.filter(row => String(row.ops_assigned_to_user_id || "") !== String(req.user.id || ""));
      if (blocked.length) {
        return res.status(409).json({ success: false, error: "One or more tickets are not assigned to you." });
      }
    }

    const updateQuery = supabase
      .from("master_orders")
      .update({
        ops_assigned_to_user_id: null,
        ops_assigned_to_name: null,
        ops_assigned_at: null
      })
      .in("order_id_clean", orderIds)
      .select("order_id_clean, ops_assigned_to_user_id, ops_assigned_to_name, ops_assigned_at");

    const { data, error } = isAdminClaimOwner(req)
      ? await updateQuery
      : await updateQuery.eq("ops_assigned_to_user_id", req.user.id || null);
    if (error) throw error;

    if (!Array.isArray(data) || data.length === 0) {
      return res.status(409).json({ success: false, error: "One or more tickets are not assigned to you." });
    }
    if (data.length !== orderIds.length && !isAdminClaimOwner(req)) {
      return res.status(409).json({ success: false, error: "One or more tickets are not assigned to you." });
    }

    res.json({ success: true, updated: data.length, data });
  } catch (err) {
    logServerError("ops-workspace/unassign-ticket", err);
    res.status(err.statusCode || 500).json({ success: false, error: err.message });
  }
});

app.post("/api/ops-workspace/remark", requireAuth, requireOpsWorkspaceAccess, async (req, res) => {
  try {
    const role = req.user?.userRole;
    const canWrite = hasPermission(req.user, "opsWorkspaceAccess");
    if (!canWrite) {
      return res.status(403).json({ success: false, error: "Not allowed to update remarks" });
    }

    const orderId = String(req.body?.orderId || "").trim();
    const remark = String(req.body?.remark ?? "").trim();
    const notes = String(req.body?.notes ?? "").trim();
    if (!orderId) return res.status(400).json({ success: false, error: "Order ID is required" });
    if (remark.length > 2000 || notes.length > 2000) return res.status(400).json({ success: false, error: "Remark or notes is too long (max 2000 characters)" });

    const { data: masterRow, error: fetchError } = await supabase
      .from("master_orders")
      .select("ops_assigned_to_user_id, shopify_status, current_status, awb, ops_remarks, ops_notes")
      .eq("order_id_clean", orderId)
      .single();
    if (fetchError) throw fetchError;
    requireOpsClaimOwnership(masterRow, req);

    const now = new Date().toISOString();
    const patch = {
      ops_remarks: remark || null,
      ops_notes: notes || null,
      ops_agent: req.user?.employeeName || null,
      ops_updated_at: now,
      ops_assigned_to_user_id: null,
      ops_assigned_to_name: null,
      ops_assigned_at: null,
      last_action_by: req.user?.employeeName || null,
      last_action_at: now,
      updated_at: now
    };

    const { data, error } = await supabase
      .from("master_orders")
      .update(patch)
      .eq("order_id_clean", orderId)
      .select("order_id_clean, ops_remarks, ops_notes")
      .single();
    if (error) throw error;

    res.json({ success: true, data });
  } catch (err) {
    logServerError("ops-workspace/remark", err);
    res.status(500).json({ success: false, error: err.message });
  }
});

app.get("/api/workspace/orders", requireAuth, requireNdrOfdRtoAccess, async (req, res) => {
  const rpcAbortController = new AbortController();
  const abortRpc = () => rpcAbortController.abort();
  req.once("aborted", abortRpc);
  try {
    const filters = resolveWorkspaceOrderFilters(req.query);
    const { type } = filters;
    const page = Math.max(parseInt(req.query.page, 10) || 1, 1);
    const requestedPageSize = parseInt(req.query.pageSize, 10) || 50;
    const pageSize = [50, 100].includes(requestedPageSize) ? requestedPageSize : 50;

    const payload = await getWorkspaceOrdersPage(filters, page, pageSize, req.user.id, rpcAbortController.signal);
    if (req.aborted) return;

    const rows = Array.isArray(payload.data) ? payload.data : [];
    const totalCount = Number(payload.totalCount ?? payload.total_count ?? 0);
    const totalPages = totalCount > 0 ? Math.ceil(totalCount / pageSize) : 0;
    const stats = payload.stats || {};
    const totalMatchingCount = Number(stats.totalMatchingCount ?? stats.total_matching_count ?? totalCount);
    const visibleCount = Number(stats.visibleCount ?? stats.visible_count ?? totalCount);
    const teamVisibleCount = Number(stats.teamVisibleCount ?? stats.team_visible_count ?? visibleCount);
    const codCount = Number(stats.codCount ?? stats.cod_count ?? 0);
    const prepaidCount = Number(stats.prepaidCount ?? stats.prepaid_count ?? 0);
    const completedCount = Number(stats.completedCount ?? stats.completed_count ?? 0);
    const mappedRows = rows.map(mapOrder);

    res.json({
      success: true,
      type,
      page,
      pageSize,
      totalCount,
      totalPages,
      hasPreviousPage: page > 1,
      hasNextPage: totalPages > 0 && page < totalPages,
      stats: {
        totalMatchingCount,
        visibleCount,
        teamVisibleCount,
        codCount,
        prepaidCount,
        completedCount
      },
      data: mappedRows
    });

  } catch (err) {
    if (req.aborted || err?.name === "AbortError") return;
    res.status(500).json({
      success: false,
      error: err.message
    });
  } finally {
    req.off("aborted", abortRpc);
  }
});

app.get("/api/workspace/export", requireAuth, requireNdrOfdRtoAccess, async (req, res) => {
  const rpcAbortController = new AbortController();
  const abortRpc = () => rpcAbortController.abort();
  req.once("aborted", abortRpc);
  try {
    const filters = resolveWorkspaceOrderFilters(req.query);
    const safeType = filters.type.toLowerCase();
    const stamp = getIndiaDateKey(new Date());
    const exportPageSize = 1000;
    const fallbackAgentName = req.user?.employeeName || "";

    res.setHeader("Content-Type", "text/csv; charset=utf-8");
    res.setHeader("Content-Disposition", `attachment; filename="workspace_${safeType}_${stamp}.csv"`);
    res.write("\uFEFF" + ["Order ID", "AWB", "Status", "Agent Name", "Remarks", "Note"].map(csvEscape).join(",") + "\r\n");

    let page = 1;
    while (true) {
      const payload = await getWorkspaceOrdersPage(filters, page, exportPageSize, req.user.id, rpcAbortController.signal);
      const rows = Array.isArray(payload.data) ? payload.data : [];
      if (!rows.length) break;

      for (const row of rows) {
        res.write(workspaceExportCsvLine(row, fallbackAgentName));
      }

      if (rows.length < exportPageSize) break;
      page += 1;
    }

    res.end();
  } catch (err) {
    if (req.aborted || err?.name === "AbortError") return;
    if (res.headersSent) {
      console.error("workspace export failed after headers sent", err);
      return res.end();
    }
    res.status(500).json({ success: false, error: err.message });
  } finally {
    req.off("aborted", abortRpc);
  }
});

app.post("/api/workspace/assign-ticket", requireAuth, requireNdrOfdRtoAccess, async (req, res) => {
  try {
    const orderId = String(req.body?.order_id_clean || "").trim();
    if (!orderId) {
      return res.status(400).json({ success: false, error: "order_id_clean missing" });
    }

    const { data, error } = await supabase
      .from("master_orders")
      .update({
        assigned_to_user_id: req.user.id,
        assigned_to_name: req.user.employeeName || null
      })
      .eq("order_id_clean", orderId)
      .is("assigned_to_user_id", null)
      .select("order_id_clean")
      .limit(1);

    if (error) throw error;

    if (!Array.isArray(data) || data.length === 0) {
      return res.status(409).json({
        success: false,
        error: "This ticket is already assigned to another agent."
      });
    }

    res.json({ success: true, order_id_clean: orderId });
  } catch (err) {
    res.status(err.statusCode || 500).json({
      success: false,
      error: err.message
    });
  }
});

app.post("/api/workspace/unassign-ticket", requireAuth, requireNdrOfdRtoAccess, async (req, res) => {
  try {
    const orderId = String(req.body?.order_id_clean || "").trim();
    if (!orderId) {
      return res.status(400).json({ success: false, error: "order_id_clean missing" });
    }

    const { data, error } = await supabase
      .from("master_orders")
      .update({
        assigned_to_user_id: null,
        assigned_to_name: null
      })
      .eq("order_id_clean", orderId)
      .eq("assigned_to_user_id", req.user.id)
      .select("order_id_clean")
      .limit(1);

    if (error) throw error;

    if (!Array.isArray(data) || data.length === 0) {
      return res.status(409).json({
        success: false,
        error: "This ticket is not assigned to you."
      });
    }

    res.json({ success: true, order_id_clean: orderId });
  } catch (err) {
    res.status(err.statusCode || 500).json({
      success: false,
      error: err.message
    });
  }
});

app.get("/api/workspace/logs/:orderId", requireAuth, requireNdrOfdRtoAccess, async (req, res) => {
  try {
    const orderId = req.params.orderId;

    const { data, error } = await supabase
      .from("order_logs")
      .select("id, action_id, order_id_clean, action_section, field_name, old_value, new_value, agent_name, created_at")
      .eq("order_id_clean", orderId)
      .order("created_at", { ascending: false });

    if (error) throw error;

    const { data: journeyRows, error: journeyError } = await supabase
      .from("order_journey_logs")
      .select("id, order_id_clean, event_date, event_type, previous_event_type, transition_code, transition_source, transition_at, source_action_id, warning_reason, created_at")
      .eq("order_id_clean", orderId)
      .order("event_date", { ascending: false })
      .order("created_at", { ascending: false });

    if (journeyError) throw journeyError;

    res.json({
      success: true,
      data,
      journey: journeyRows || []
    });

  } catch (err) {
    res.status(500).json({
      success: false,
      error: err.message
    });
  }
});

app.get("/api/abc-workspace/logs/:leadId", requireAuth, requireAbcWorkspaceAccess, async (req, res) => {
  try {
    const { data, error } = await supabase
      .from("abc_lead_actions")
      .select("id, action_type, actor_name, remark, notes, draft_order_id, worked_at, created_at")
      .eq("abc_lead_id", req.params.leadId)
      .order("created_at", { ascending: false });
    if (error) throw error;
    res.json({ success: true, data: data || [] });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// Real, editable master_orders columns per section. These are the only fields
// that drive change detection, logging and master updates. Agent names and
// *_updated_at stamps are derived server-side from the authenticated user and
// are never trusted from the browser.
const CS_EDIT_FIELDS = ["cs_remarks", "cs_notes"];
const OPS_EDIT_FIELDS = ["ops_remarks", "ops_notes"];
const RTO_EDIT_FIELDS = ["rto_manual_dispatch_date", "rto_courier_partner", "rto_awb"];
const ALL_EDIT_FIELDS = [...CS_EDIT_FIELDS, ...OPS_EDIT_FIELDS, ...RTO_EDIT_FIELDS];

const WORKSPACE_EDITABLE_FIELDS = new Set(ALL_EDIT_FIELDS);

// followup_date is sent by the legacy form but has no column on master_orders,
// so we silently ignore it instead of letting it break the save.
const WORKSPACE_IGNORED_FIELDS = new Set(["followup_date"]);

function sectionOfField(fieldName) {
  if (CS_EDIT_FIELDS.includes(fieldName)) return "CS";
  if (OPS_EDIT_FIELDS.includes(fieldName)) return "OPS";
  return "OPS";
}

// Compare submitted values against the live database row, not frontend state.
function normalizeComparable(value) {
  if (value === null || value === undefined) return "";
  return String(value).trim();
}

// Atomically persist a workspace Save. Prefers the transactional RPC
// (save_workspace_case) so logs + master commit together. If that function is
// not yet deployed, falls back to a guarded path: insert logs first, update
// master second, and remove the just-inserted logs if the master update fails,
// so we never leave master updated with order_logs empty.
async function persistWorkspaceSave({ orderId, actionId, agentName, agentUserId, agentRole, queueType, statusAtAction, awbAtAction, logRows, masterUpdate }) {
  const rpc = await supabase.rpc("save_workspace_case", {
    p_order_id_clean: orderId,
    p_action_id: actionId,
    p_agent_name: agentName,
    p_log_rows: logRows,
    p_master_update: masterUpdate,
    p_agent_user_id: agentUserId || null,
    p_agent_role: agentRole || null,
    p_queue_type: queueType || null
  });

  if (!rpc.error) {
    const inserted = rpc.data && typeof rpc.data.logs_inserted === "number"
      ? rpc.data.logs_inserted
      : logRows.length;
    return { logsInserted: inserted, via: "rpc" };
  }

  const functionMissing =
    rpc.error.code === "PGRST202" ||
    /save_workspace_case/i.test(rpc.error.message || "") ||
    /could not find the function|schema cache/i.test(rpc.error.message || "");

  if (!functionMissing) {
    if (/assigned to another agent/i.test(rpc.error.message || "")) {
      rpc.error.statusCode = 409;
    }
    // The error came from inside the transaction, so nothing was committed.
    throw rpc.error;
  }

  // ---- Fallback (no transaction available): logs first, master second ----
  const baseRows = logRows.map(r => ({
    order_id_clean: orderId,
    action_section: r.action_section,
    field_name: r.field_name,
    old_value: r.old_value,
    new_value: r.new_value,
    agent_name: r.agent_name || agentName,
    action_id: actionId
  }));
  // Include report snapshots/attribution when those columns exist; if they don't
  // (migration not applied yet) retry with the minimal column set.
  const snapshotRows = logRows.map((r, index) => ({
    ...baseRows[index],
    agent_user_id: r.agent_user_id || agentUserId || null,
    agent_role: agentRole || null,
    queue_type: r.queue_type || queueType || null,
    status_at_action: r.status_at_action ?? statusAtAction ?? null,
    awb_at_action: r.awb_at_action ?? awbAtAction ?? null
  }));

  let logError = (await supabase.from("order_logs").insert(snapshotRows)).error;
  if (logError && /column .* does not exist|could not find|schema cache|PGRST204/i.test(logError.message || "")) {
    logError = (await supabase.from("order_logs").insert(baseRows)).error;
  }
  if (logError) throw logError;

  const now = new Date().toISOString();
  const masterPayload = { ...masterUpdate, last_action_by: agentName || null, last_action_at: now, updated_at: now };
  // Resolve the *_updated_at marker keys to a concrete timestamp.
  ["cs_updated_at", "ops_updated_at", "rto_updated_at"].forEach(k => {
    if (Object.prototype.hasOwnProperty.call(masterPayload, k)) masterPayload[k] = now;
  });

  const { data: updatedRows, error: updateError } = await supabase
    .from("master_orders")
    .update(masterPayload)
    .eq("order_id_clean", orderId)
    .or(`assigned_to_user_id.is.null,assigned_to_user_id.eq.${agentUserId}`)
    .select("order_id_clean");

  if (updateError) {
    // Roll back the logs we just inserted so the save is all-or-nothing.
    await supabase.from("order_logs").delete().eq("action_id", actionId);
    throw updateError;
  }

  if (!Array.isArray(updatedRows) || updatedRows.length === 0) {
    await supabase.from("order_logs").delete().eq("action_id", actionId);
    const conflict = new Error("This ticket is assigned to another agent.");
    conflict.statusCode = 409;
    throw conflict;
  }

  return { logsInserted: snapshotRows.length, via: "fallback" };
}

async function getCsWorkspaceOrdersPage(filters, page, pageSize, currentUserId) {
  const rpcParams = {
    p_search: filters.search,
    p_payment: filters.payment,
    p_action_type: filters.actionType,
    p_work_status: filters.workStatus,
    p_store_credit_filter: filters.storeCreditFilter,
    p_assignment: filters.assignment,
    p_current_user_id: currentUserId || null,
    p_page: page,
    p_page_size: pageSize,
    p_sort_dir: filters.sortDir || "desc"
  };

  const { data, error } = await supabase.rpc("get_cs_workspace_orders_paginated_v2", rpcParams);
  if (error) {
    throw new Error(`${error.message}. Ensure sql/get_cs_workspace_orders_paginated.sql has been run in Supabase.`);
  }

  return normalizeRpcPayload(data);
}

function csWorkspaceExportCsvLine(row) {
  const latest = {
    type: row.cs_latest_action_label || "",
    by: row.cs_latest_action_by || "",
    at: row.cs_latest_action_at || "",
    summary: row.cs_latest_action_summary || ""
  };

  return [
    csvEscape(row.order_id || row.order_id_clean || ""),
    csvEscape(row.customer_name || ""),
    csvEscape(row.phone || ""),
    csvEscape(row.payment_method || ""),
    csvEscape(row.current_status || ""),
    csvEscape(latest.type),
    csvEscape(latest.by),
    csvEscape(latest.at),
    csvEscape(latest.summary)
  ].join(",") + "\r\n";
}

app.post("/api/workspace/save", requireAuth, requireNdrOfdRtoAccess, async (req, res) => {
  try {
    const { order_id_clean, newData: requestedNewData } = req.body;
    const submitted = requestedNewData || {};
    const agentName = req.user.employeeName;
    const agentRole = req.user.userRole || null;
    const actionId = crypto.randomUUID();

    if (!order_id_clean) {
      return res.status(400).json({ success: false, error: "order_id_clean missing" });
    }

    const allowed = WORKSPACE_EDITABLE_FIELDS;

    // Reject attempts to edit another section's fields (ignore known no-op fields).
    const blocked = Object.keys(submitted).filter(field =>
      ALL_EDIT_FIELDS.includes(field) &&
      !allowed.has(field) &&
      normalizeComparable(submitted[field]) !== "" &&
      !WORKSPACE_IGNORED_FIELDS.has(field)
    );
    if (blocked.length) {
      return res.status(403).json({ success: false, error: `Unauthorized workspace fields: ${blocked.join(", ")}` });
    }

    // Source of truth for old values: the live database row.
    const { data: masterRow, error: fetchError } = await supabase
      .from("master_orders")
      .select("*")
      .eq("order_id_clean", order_id_clean)
      .single();

    if (fetchError) throw fetchError;

    if (!masterRow?.assigned_to_user_id) {
      return res.status(409).json({ success: false, error: "Assign this ticket to yourself before saving." });
    }

    if (masterRow.assigned_to_user_id !== req.user.id) {
      return res.status(409).json({ success: false, error: "This ticket is assigned to another agent." });
    }

    const has = field => Object.prototype.hasOwnProperty.call(submitted, field);

    // Detect changes by comparing submitted values to the DB row directly.
    const changedFields = [...allowed].filter(field => {
      if (!has(field)) return false;
      return normalizeComparable(masterRow[field]) !== normalizeComparable(submitted[field]);
    });

    const csChanged = CS_EDIT_FIELDS.some(f => changedFields.includes(f));
    const opsChanged = OPS_EDIT_FIELDS.some(f => changedFields.includes(f));
    const rtoChanged = RTO_EDIT_FIELDS.some(f => changedFields.includes(f));

    // Build the master update for changed sections only. Blank sections never
    // receive an agent name or *_updated_at stamp.
    const masterUpdate = {};
    const put = (key, field) => { masterUpdate[key] = normalizeComparable(submitted[field]) || null; };

    if (csChanged) {
      masterUpdate.cs_agent = agentName;
      if (has("cs_remarks")) put("cs_remarks", "cs_remarks");
      if (has("cs_notes")) put("cs_notes", "cs_notes");
      masterUpdate.cs_updated_at = true;
    }

    if (opsChanged) {
      if (has("ops_remarks")) put("ops_remarks", "ops_remarks");
      if (has("ops_notes")) put("ops_notes", "ops_notes");
    }

    if (rtoChanged) {
      if (has("rto_manual_dispatch_date")) put("rto_manual_dispatch_date", "rto_manual_dispatch_date");
      if (has("rto_courier_partner")) put("rto_courier_partner", "rto_courier_partner");
      if (has("rto_awb")) put("rto_awb", "rto_awb");
      masterUpdate.rto_updated_at = true;
    }

    // RTO actions are performed by OPS/ADMIN, so stamp the OPS owner too.
    if (opsChanged || rtoChanged) {
      masterUpdate.ops_agent = agentName;
      masterUpdate.ops_updated_at = true;
    }

    // Any successful save should count as the row being worked today, even if
    // the visible change is only a remark update.
    const now = new Date().toISOString();
    masterUpdate.last_action_by = agentName || null;
    masterUpdate.last_action_at = now;
    masterUpdate.updated_at = now;

    masterUpdate.assigned_to_user_id = null;
    masterUpdate.assigned_to_name = null;

    // Attribution and snapshots come from auth + the live master row; the queue
    // is the active workspace tab sent by the browser.
    const queueType = normalizeAllowed(req.body.queue_type || req.body.action_section, ["NDR", "OFD", "RTO", "SEARCH"], null);
    const statusAtAction = masterRow.current_status ?? null;
    const awbAtAction = masterRow.awb ?? null;

    const logRows = changedFields.map(field => ({
      action_section: sectionOfField(field),
      queue_type: queueType,
      field_name: field,
      old_value: normalizeComparable(masterRow[field]),
      new_value: normalizeComparable(submitted[field]),
      agent_name: agentName,
      agent_user_id: req.user.id,
      status_at_action: statusAtAction,
      awb_at_action: awbAtAction
    }));

    if (logRows.length === 0) {
      return res.status(400).json({ success: false, error: "No changes detected" });
    }

    const { logsInserted } = await persistWorkspaceSave({
      orderId: order_id_clean,
      actionId,
      agentName,
      agentUserId: req.user.id,
      agentRole,
      queueType,
      statusAtAction,
      awbAtAction,
      logRows,
      masterUpdate
    });

    const sectionsUpdated = [];
    if (csChanged) sectionsUpdated.push("CS");
    if (opsChanged) sectionsUpdated.push("OPS");
    if (rtoChanged) sectionsUpdated.push("RTO");

    // Record the NDR -> RTO journey transition when RTO fields changed. This is
    // a secondary, idempotent write; failure here must not fail the save that
    // already committed.
    let journeyWarning;
    if (rtoChanged) {
      const { error: journeyError } = await supabase.rpc("record_manual_rto_transition", {
        p_order_id_clean: order_id_clean,
        p_action_id: actionId,
        p_employee_name: agentName,
        p_employee_role: agentRole
      });
      if (journeyError) journeyWarning = journeyError.message;
    }

    scheduleReportFactsRefresh("workspace-save", { orderIds: [order_id_clean] });

    res.json({
      success: true,
      message: "Case saved successfully",
      action_id: actionId,
      logs_inserted: logsInserted,
      sections_updated: sectionsUpdated,
      ...(journeyWarning ? { journey_warning: journeyWarning } : {})
    });

  } catch (err) {
    if (/No changes detected/i.test(err.message || "")) {
      return res.status(400).json({ success: false, error: "No changes detected" });
    }
    res.status(err.statusCode || 500).json({
      success: false,
      error: err.message
    });
  }
});

app.get("/api/cs-workspace/orders", requireAuth, requireCsWorkspaceAccess, async (req, res) => {
  try {
    const filters = resolveCsWorkspaceFilters(req.query);
    const page = Math.max(parseInt(req.query.page, 10) || 1, 1);
    const requestedPageSize = parseInt(req.query.pageSize, 10) || 50;
    const pageSize = [50, 100].includes(requestedPageSize) ? requestedPageSize : 50;

    const payload = await getCsWorkspaceOrdersPage(filters, page, pageSize, req.user.id);
    const rows = Array.isArray(payload.data) ? payload.data : [];
    const totalCount = Number(payload.totalCount ?? payload.total_count ?? 0);
    const totalPages = totalCount > 0 ? Math.ceil(totalCount / pageSize) : 0;

    res.json({
      success: true,
      page,
      pageSize,
      totalCount,
      totalPages,
      hasPreviousPage: page > 1,
      hasNextPage: totalPages > 0 && page < totalPages,
      data: rows.map(mapCsWorkspaceOrder)
    });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

app.get("/api/cs-workspace/export", requireAuth, requireCsWorkspaceAccess, async (req, res) => {
  try {
    const filters = resolveCsWorkspaceFilters(req.query);
    const stamp = getIndiaDateKey(new Date());
    const pageSize = 1000;

    res.setHeader("Content-Type", "text/csv; charset=utf-8");
    res.setHeader("Content-Disposition", `attachment; filename="CS_Workspace_${stamp}.csv"`);
    res.write("\uFEFF" + [
      "Order ID",
      "Customer",
      "Phone",
      "Payment",
      "Status",
      "Latest CS Action",
      "Latest Action By",
      "Latest Action At",
      "Latest Summary"
    ].map(csvEscape).join(",") + "\r\n");

    let page = 1;
    while (true) {
      const payload = await getCsWorkspaceOrdersPage(filters, page, pageSize, req.user.id);
      const rows = Array.isArray(payload.data) ? payload.data : [];
      if (!rows.length) break;
      for (const row of rows) {
        res.write(csWorkspaceExportCsvLine(row));
      }
      if (rows.length < pageSize) break;
      page += 1;
    }

    res.end();
  } catch (err) {
    if (res.headersSent) return res.end();
    res.status(500).json({ success: false, error: err.message });
  }
});

app.post("/api/cs-workspace/assign-ticket", requireAuth, requireCsWorkspaceAccess, async (req, res) => {
  try {
    if (!hasPermission(req.user, "csWorkspaceAccess")) {
      return res.status(403).json({ success: false, error: "Workspace edit access required" });
    }

    const orderId = String(req.body?.order_id_clean || "").trim();
    if (!orderId) {
      return res.status(400).json({ success: false, error: "order_id_clean missing" });
    }

    const { data, error } = await supabase
      .from("master_orders")
      .update({
        cs_assigned_to_user_id: req.user.id,
        cs_assigned_to_name: req.user.employeeName || null,
        cs_assigned_at: new Date().toISOString()
      })
      .eq("order_id_clean", orderId)
      .is("cs_assigned_to_user_id", null)
      .select("order_id_clean")
      .limit(1);

    if (error) throw error;
    if (!Array.isArray(data) || data.length === 0) {
      return res.status(409).json({ success: false, error: "This ticket is already assigned to another agent." });
    }

    res.json({ success: true, order_id_clean: orderId });
  } catch (err) {
    res.status(err.statusCode || 500).json({ success: false, error: err.message });
  }
});

app.post("/api/cs-workspace/unassign-ticket", requireAuth, requireCsWorkspaceAccess, async (req, res) => {
  try {
    if (!hasPermission(req.user, "csWorkspaceAccess")) {
      return res.status(403).json({ success: false, error: "Workspace edit access required" });
    }

    const orderId = String(req.body?.order_id_clean || "").trim();
    if (!orderId) {
      return res.status(400).json({ success: false, error: "order_id_clean missing" });
    }

    const updateQuery = supabase
      .from("master_orders")
      .update({
        cs_assigned_to_user_id: null,
        cs_assigned_to_name: null,
        cs_assigned_at: null
      })
      .eq("order_id_clean", orderId)
      .select("order_id_clean")
      .limit(1);

    const { data, error } = req.user?.userRole === "ADMIN"
      ? await updateQuery
      : await updateQuery.or(`cs_assigned_to_user_id.is.null,cs_assigned_to_user_id.eq.${req.user.id}`);

    if (error) throw error;
    if (!Array.isArray(data) || data.length === 0) {
      return res.status(409).json({ success: false, error: "This ticket is not assigned to you." });
    }

    res.json({ success: true, order_id_clean: orderId });
  } catch (err) {
    res.status(err.statusCode || 500).json({ success: false, error: err.message });
  }
});

app.post("/api/cs-workspace/save", requireAuth, requireCsWorkspaceAccess, async (req, res) => {
  try {
    if (!hasPermission(req.user, "csWorkspaceAccess")) {
      return res.status(403).json({ success: false, error: "Workspace edit access required" });
    }

    const orderId = cleanCsText(req.body?.order_id_clean);
    const actionType = normalizeCsActionType(
      req.body?.action_type ||
      req.body?.actionType ||
      req.body?.cs_action_type ||
      req.body?.csActionType
    );
    const submitted = req.body?.newData || req.body?.data || req.body?.payload || {};

    if (!orderId) {
      return res.status(400).json({ success: false, error: "order_id_clean missing" });
    }

    const { data: row, error: fetchError } = await supabase
      .from("master_orders")
      .select("*")
      .eq("order_id_clean", orderId)
      .single();
    if (fetchError) throw fetchError;

    if (!row?.cs_assigned_to_user_id) {
      return res.status(409).json({ success: false, error: "Assign this ticket to yourself before saving." });
    }
    if (String(row.cs_assigned_to_user_id) !== String(req.user.id || "")) {
      return res.status(409).json({ success: false, error: "This ticket is assigned to another agent." });
    }

    const plan = buildCsActionPlan({
      actionType,
      submitted,
      row,
      agentName: req.user.employeeName || "",
      agentUserId: req.user.id,
      now: new Date().toISOString()
    });

    const actionId = crypto.randomUUID();
    const rpcParams = {
      p_order_id_clean: orderId,
      p_action_id: actionId,
      p_agent_name: req.user.employeeName || "",
      p_agent_user_id: req.user.id,
      p_agent_role: req.user.userRole || null,
      p_action_type: plan.actionType,
      p_lead_replacement_order_id: plan.actionType === "LEAD_REPLACEMENT" ? plan.normalizedValues.lead_replacement_order_id : null,
      p_lead_replacement_notes: plan.actionType === "LEAD_REPLACEMENT" ? plan.normalizedValues.lead_replacement_notes : null,
      p_warehouse_debit_note_amount: plan.actionType === "WAREHOUSE_DEBIT_NOTE_RAISED" ? plan.normalizedValues.warehouse_debit_note_amount : null,
      p_warehouse_debit_note_notes: plan.actionType === "WAREHOUSE_DEBIT_NOTE_RAISED" ? plan.normalizedValues.warehouse_debit_note_notes : null,
      p_store_credit_issued_amount: plan.actionType === "STORE_CREDIT_ISSUED" ? plan.normalizedValues.store_credit_issued_amount : null,
      p_store_credit_issued_notes: plan.actionType === "STORE_CREDIT_ISSUED" ? plan.normalizedValues.store_credit_issued_notes : null,
      p_store_credit_issued_approved_by: plan.actionType === "STORE_CREDIT_ISSUED" ? plan.normalizedValues.store_credit_issued_approved_by : null,
      p_refund_issued_amount: plan.actionType === "REFUND_ISSUED" ? plan.normalizedValues.refund_issued_amount : null,
      p_refund_issued_notes: plan.actionType === "REFUND_ISSUED" ? plan.normalizedValues.refund_issued_notes : null,
      p_refund_issued_approved_by: plan.actionType === "REFUND_ISSUED" ? plan.normalizedValues.refund_issued_approved_by : null
    };

    const { data: rpcData, error } = await supabase.rpc("save_cs_workspace_case", rpcParams);
    if (error) throw error;

    res.json({
      success: true,
      action_id: actionId,
      logs_inserted: Number(rpcData?.logs_inserted ?? plan.changes.length),
      action_type: plan.actionType,
      action_label: plan.actionLabel
    });
  } catch (err) {
    if (/No changes detected/i.test(err.message || "")) {
      return res.status(400).json({ success: false, error: "No changes detected" });
    }
    res.status(err.statusCode || 500).json({ success: false, error: err.message });
  }
});

function isUuid(value) {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(String(value || ""));
}

app.delete("/api/workspace/actions/:actionId", requireAuth, requireRemarkDeleteAccess, async (req, res) => {
  try {
    const actionId = String(req.params.actionId || "").trim();
    const orderId = String(req.body?.order_id_clean || "").trim();
    const reason = String(req.body?.reason || "").trim();
    const journeyLogIds = Array.isArray(req.body?.journey_log_ids) ? req.body.journey_log_ids : [];

    if (!isUuid(actionId)) {
      return res.status(400).json({ success: false, error: "Valid action ID is required" });
    }

    if (!orderId) {
      return res.status(400).json({ success: false, error: "Order ID is required" });
    }

    if (reason.length < 8) {
      return res.status(400).json({ success: false, error: "Deletion reason must be at least 8 characters" });
    }

    if (!journeyLogIds.every(id => Number.isInteger(Number(id)) && Number(id) > 0)) {
      return res.status(400).json({ success: false, error: "Journey log IDs must be positive integers" });
    }

    const { data, error } = await supabase.rpc("delete_workspace_action", {
      p_order_id_clean: orderId,
      p_action_id: actionId,
      p_deleted_by_user_id: req.user.id,
      p_deleted_by_name: req.user.employeeName,
      p_deleted_by_role: req.user.userRole,
      p_delete_reason: reason,
      p_delete_journey_log_ids: journeyLogIds.map(id => Number(id))
    });

    if (error) throw error;

    scheduleReportFactsRefresh("workspace-delete", { orderIds: [orderId] });

    res.json({
      success: true,
      result: data
    });
  } catch (err) {
    res.status(500).json({
      success: false,
      error: err.message
    });
  }
});

// ===================== Operations Reports =====================

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

function isValidDateKey(value) {
  if (!ISO_DATE.test(String(value || ""))) return false;
  const d = new Date(value + "T00:00:00Z");
  return !Number.isNaN(d.getTime());
}

// Resolve the date range from query params (range=today|yesterday|custom).
function resolveReportRange(query) {
  const range = String(query.range || "today").toLowerCase();
  const today = reportEngine.todayIst();
  if (range === "today") return { fromDate: today, toDate: today };
  if (range === "yesterday") {
    const y = reportEngine.shiftIstDate(today, -1);
    return { fromDate: y, toDate: y };
  }
  // custom
  const from = String(query.from || "");
  const to = String(query.to || "");
  if (!isValidDateKey(from) || !isValidDateKey(to)) {
    const err = new Error("Valid from and to dates are required for a custom range");
    err.statusCode = 400;
    throw err;
  }
  if (from > to) {
    const err = new Error("from date cannot be after to date");
    err.statusCode = 400;
    throw err;
  }
  return { fromDate: from, toDate: to };
}

// Resolve the agent filter (ALL / UNASSIGNED / a specific employee UUID).
function resolveAgentFilter(rawAgent) {
  const agent = String(rawAgent || "ALL").trim();
  if (!agent || agent.toUpperCase() === "ALL") return { agentMode: "ALL", agentUserId: null };
  if (agent.toUpperCase() === "UNASSIGNED") return { agentMode: "UNASSIGNED", agentUserId: null };
  if (!isUuid(agent)) {
    const err = new Error("Invalid agent filter");
    err.statusCode = 400;
    throw err;
  }
  return { agentMode: "AGENT", agentUserId: agent };
}

function resolvePreviewPaging(query) {
  const page = Math.max(parseInt(query.page, 10) || 1, 1);
  const pageSize = Math.min(Math.max(parseInt(query.pageSize, 10) || 50, 1), 100);
  return { page, pageSize };
}

function logReportTiming(name, startedAt, queryMs, rowCount) {
  console.log(`[report:${name}] total_ms=${Date.now() - startedAt} supabase_ms=${queryMs} row_count=${rowCount}`);
}

function applyReportCache(req, res) {
  if (String(req.query.refresh || "") === "1") {
    res.setHeader("Cache-Control", "no-store");
  } else {
    res.setHeader("Cache-Control", "private, max-age=30");
  }
}

const REPORT_CACHE_TTL_MS = 2 * 60 * 1000;
const REPORT_CACHE_MAX = 25;
const reportCache = new Map();
const pnlCache = new Map();
const PNL_CACHE_TTL_MS = 2 * 60 * 1000;
const PNL_CACHE_MAX = 25;

function buildReportCacheKey(reportName, { fromDate, toDate, agentMode, agentUserId, factsVersion = "" }) {
  return [reportName, fromDate, toDate, agentMode, agentUserId || "", factsVersion || ""].join("|");
}

function readReportCache(key) {
  const entry = reportCache.get(key);
  if (!entry) return null;
  if (entry.expiresAt <= Date.now()) {
    reportCache.delete(key);
    return null;
  }
  return entry.value;
}

function writeReportCache(key, value) {
  reportCache.set(key, {
    value,
    expiresAt: Date.now() + REPORT_CACHE_TTL_MS
  });

  if (reportCache.size <= REPORT_CACHE_MAX) return;
  const oldestKey = reportCache.keys().next().value;
  if (oldestKey) reportCache.delete(oldestKey);
}

function clearReportCache() {
  reportCache.clear();
}

function buildPnlCacheKey(monthKey, factsVersion = "") {
  return [monthKey, factsVersion || ""].join("|");
}

function readPnlCache(key) {
  const entry = pnlCache.get(key);
  if (!entry) return null;
  if (entry.expiresAt <= Date.now()) {
    pnlCache.delete(key);
    return null;
  }
  return entry.value;
}

function writePnlCache(key, value) {
  pnlCache.set(key, {
    value,
    expiresAt: Date.now() + PNL_CACHE_TTL_MS
  });

  if (pnlCache.size <= PNL_CACHE_MAX) return;
  const oldestKey = pnlCache.keys().next().value;
  if (oldestKey) pnlCache.delete(oldestKey);
}

function clearPnlCache() {
  pnlCache.clear();
}

function normalizeRefreshReportOptions(options = {}) {
  const normalizedOrderIds = Array.isArray(options.orderIds) && options.orderIds.length
    ? [...new Set(options.orderIds.map(value => String(value || "").trim()).filter(Boolean))]
    : null;
  const fromDate = options.fromDate || null;
  const toDate = options.toDate || null;
  return {
    orderIds: normalizedOrderIds,
    fromDate,
    toDate,
    fullRefresh: !normalizedOrderIds && !fromDate && !toDate
  };
}

function snapshotPendingReportRefresh() {
  const orderIds = reportFactsRefreshState.fullRefresh ? null : [...reportFactsRefreshState.orderIds];
  const fromDate = reportFactsRefreshState.fullRefresh ? null : reportFactsRefreshState.fromDate;
  const toDate = reportFactsRefreshState.fullRefresh ? null : reportFactsRefreshState.toDate;
  const reason = reportFactsRefreshState.reason || "";
  reportFactsRefreshState.fullRefresh = false;
  reportFactsRefreshState.orderIds.clear();
  reportFactsRefreshState.fromDate = null;
  reportFactsRefreshState.toDate = null;
  reportFactsRefreshState.reason = "";
  return { orderIds, fromDate, toDate, reason };
}

async function flushQueuedReportFactsRefresh() {
  if (reportFactsRefreshState.inFlight) return;
  if (reportFactsRefreshState.timer) {
    clearTimeout(reportFactsRefreshState.timer);
    reportFactsRefreshState.timer = null;
  }
  if (!reportFactsRefreshState.fullRefresh && !reportFactsRefreshState.orderIds.size && !reportFactsRefreshState.fromDate && !reportFactsRefreshState.toDate) {
    return;
  }

  reportFactsRefreshState.inFlight = true;
  const { orderIds, fromDate, toDate, reason } = snapshotPendingReportRefresh();
  try {
    await refreshReportFacts({ orderIds, fromDate, toDate });
  } catch (err) {
    logServerError("report-facts/refresh:queued", err, {
      refresh_scope: orderIds && orderIds.length ? "orderIds" : "full",
      reason
    });
  } finally {
    reportFactsRefreshState.inFlight = false;
    if (reportFactsRefreshState.fullRefresh || reportFactsRefreshState.orderIds.size || reportFactsRefreshState.fromDate || reportFactsRefreshState.toDate) {
      reportFactsRefreshState.timer = setTimeout(() => {
        reportFactsRefreshState.timer = null;
        void flushQueuedReportFactsRefresh();
      }, REPORT_FACTS_REFRESH_DEBOUNCE_MS);
    }
  }
}

function scheduleReportFactsRefresh(scope, options = {}) {
  const normalized = normalizeRefreshReportOptions(options);
  clearReportCache();
  clearPnlCache();

  if (normalized.fullRefresh) {
    reportFactsRefreshState.fullRefresh = true;
    reportFactsRefreshState.orderIds.clear();
    reportFactsRefreshState.fromDate = null;
    reportFactsRefreshState.toDate = null;
  } else if (!reportFactsRefreshState.fullRefresh) {
    if (normalized.orderIds) {
      normalized.orderIds.forEach(id => reportFactsRefreshState.orderIds.add(id));
    }
    if (normalized.fromDate) reportFactsRefreshState.fromDate = normalized.fromDate;
    if (normalized.toDate) reportFactsRefreshState.toDate = normalized.toDate;
  }

  reportFactsRefreshState.reason = scope || reportFactsRefreshState.reason || "";
  if (reportFactsRefreshState.timer) clearTimeout(reportFactsRefreshState.timer);
  reportFactsRefreshState.timer = setTimeout(() => {
    reportFactsRefreshState.timer = null;
    void flushQueuedReportFactsRefresh();
  }, REPORT_FACTS_REFRESH_DEBOUNCE_MS);
}

function isStatementTimeoutError(error) {
  const message = String(error?.message || "");
  return String(error?.code || "") === "57014" || /canceling statement due to statement timeout/i.test(message);
}

function parseFounderTargetValue(value, fieldName) {
  const num = Number(value);
  if (!Number.isFinite(num) || num < 0 || num > 100) {
    const err = new Error(`${fieldName} must be a number between 0 and 100`);
    err.statusCode = 400;
    throw err;
  }
  return Number(num.toFixed(2));
}

function parseFounderMoneyValue(value, fieldName) {
  const normalized = value === "" || value === null || value === undefined ? 0 : Number(value);
  if (!Number.isFinite(normalized) || normalized < 0) {
    const err = new Error(`${fieldName} must be a non-negative number`);
    err.statusCode = 400;
    throw err;
  }
  return Number(normalized.toFixed(2));
}

function parseFounderMonthKey(rawValue) {
  const monthKey = String(rawValue || "").trim();
  if (!/^\d{4}-\d{2}$/.test(monthKey)) {
    const err = new Error("Valid month is required in YYYY-MM format");
    err.statusCode = 400;
    throw err;
  }
  const monthStart = `${monthKey}-01`;
  if (!isValidDateKey(monthStart)) {
    const err = new Error("Valid month is required in YYYY-MM format");
    err.statusCode = 400;
    throw err;
  }
  return {
    monthKey,
    monthStart
  };
}

function expandMonthRange(fromRaw, toRaw) {
  const from = String(fromRaw || "").trim();
  const to = String(toRaw || "").trim();
  parseFounderMonthKey(from);
  parseFounderMonthKey(to);
  const fromDate = new Date(`${from}-01T00:00:00Z`);
  const toDate = new Date(`${to}-01T00:00:00Z`);
  const monthCount = (toDate.getUTCFullYear() - fromDate.getUTCFullYear()) * 12
    + toDate.getUTCMonth() - fromDate.getUTCMonth() + 1;
  if (monthCount < 1 || monthCount > 6) {
    const err = new Error("Month range must be 1 to 6 months");
    err.statusCode = 400;
    throw err;
  }
  const months = [];
  for (let index = 0; index < monthCount; index += 1) {
    const date = new Date(Date.UTC(fromDate.getUTCFullYear(), fromDate.getUTCMonth() + index, 1));
    months.push(`${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, "0")}`);
  }
  return months;
}

function getMonthEndDateKey(year, month) {
  const date = new Date(Date.UTC(year, month, 0));
  return `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, "0")}-${String(date.getUTCDate()).padStart(2, "0")}`;
}

function resolveFounderMonthRange(monthKey) {
  const monthStart = `${monthKey}-01`;
  const year = Number(monthKey.slice(0, 4));
  const month = Number(monthKey.slice(5, 7));
  const monthEnd = getMonthEndDateKey(year, month);
  const today = reportEngine.todayIst();
  return {
    startDate: monthStart,
    endDate: monthEnd > today ? today : monthEnd
  };
}

const FOUNDER_MONTHLY_INPUT_FIELDS = [
  ["costOfProduct", "cost_of_product"],
  ["adSpendsGoogle", "ad_spends_google"],
  ["adSpendsMeta", "ad_spends_meta"],
  ["shippingChargesShiprocket", "shipping_charges_shiprocket"],
  ["shippingChargesDelhivery", "shipping_charges_delhivery"],
  ["shippingChargesShadowfax", "shipping_charges_shadowfax"],
  ["shiprocketPlatformFees", "shiprocket_platform_fees"],
  ["shopifyCommission", "shopify_commission"],
  ["shopifyPlatformFees", "shopify_platform_fees"],
  ["shopifyAppsFees", "shopify_apps_fees"],
  ["gokwikCommission", "gokwik_commission"],
  ["gokwikEngageFees", "gokwik_engage_fees"],
  ["gokwikEngageMarketing", "gokwik_engage_marketing"],
  ["marketingTeamExpense", "marketing_team_expense"],
  ["shootCost", "shoot_cost"],
  ["abandonedCartClosingTeam", "abandoned_cart_closing_team"],
  ["agencyCost", "agency_cost"],
  ["websiteTeamCost", "website_team_cost"]
];

const INCENTIVE_SETTING_FIELDS = Object.keys(incentiveEngine.DEFAULT_INCENTIVE_SETTINGS);

function normalizeIncentiveSettings(row) {
  const settings = { ...incentiveEngine.DEFAULT_INCENTIVE_SETTINGS };
  for (const field of INCENTIVE_SETTING_FIELDS) {
    if (row && row[field] !== null && row[field] !== undefined) settings[field] = Number(row[field]);
  }
  return {
    ...settings,
    notes: row?.notes || "",
    isDefault: !row,
    updatedByName: row?.updated_by_name || "",
    updatedAt: row?.updated_at || null
  };
}

async function loadIncentiveSettings(monthStart) {
  const { data, error } = await supabase.from("incentive_engine_settings").select("*").eq("period_month", monthStart).maybeSingle();
  if (error) throw error;
  return normalizeIncentiveSettings(data);
}

function normalizeFounderMonthlyInputsRow(row) {
  if (!row) return null;
  const inputs = {};
  for (const [key, column] of FOUNDER_MONTHLY_INPUT_FIELDS) {
    inputs[key] = row[column];
  }
  return {
    id: row.id,
    periodMonth: row.period_month,
    ...inputs,
    notes: row.notes || "",
    createdByUserId: row.created_by_user_id || null,
    createdByName: row.created_by_name || "",
    createdAt: row.created_at || null,
    updatedByUserId: row.updated_by_user_id || null,
    updatedByName: row.updated_by_name || "",
    updatedAt: row.updated_at || null
  };
}

async function loadFounderMonthlyInputs(monthKey) {
  const { monthStart } = parseFounderMonthKey(monthKey);
  const { data, error } = await supabase
    .from("founder_monthly_inputs")
    .select("*")
    .eq("period_month", monthStart)
    .maybeSingle();
  if (error) throw error;
  return normalizeFounderMonthlyInputsRow(data);
}

async function loadFounderCustomersDashboardSnapshot({ fromDate, toDate, refresh = false, factsVersion = null } = {}) {
  const resolvedFactsVersion = factsVersion || await getReportFactsVersion();
  const cacheKey = buildReportCacheKey("founder-customers", {
    fromDate,
    toDate,
    agentMode: "ALL",
    agentUserId: null,
    factsVersion: resolvedFactsVersion
  });
  const canUseCache = !refresh;
  const cached = canUseCache ? readReportCache(cacheKey) : null;
  if (cached) {
    return {
      cacheKey,
      cacheHit: true,
      responseBody: cached,
      dashboard: cached.dashboard || {}
    };
  }

  const { data, error } = await supabase.rpc("get_founder_customers_dashboard", {
    p_start_date: fromDate,
    p_end_date: toDate
  });
  if (error) throw error;

  const dashboard = typeof data === "string" ? JSON.parse(data) : (data || {});
  const responseBody = {
    success: true,
    range: { from: fromDate, to: toDate },
    dashboard
  };
  writeReportCache(cacheKey, responseBody);
  return {
    cacheKey,
    cacheHit: false,
    responseBody,
    dashboard
  };
}

async function loadFounderPnlSnapshot({ monthKey, startDate, endDate, refresh = false, factsVersion = null } = {}) {
  const resolvedFactsVersion = factsVersion || await getReportFactsVersion();
  const cacheKey = buildPnlCacheKey(monthKey, resolvedFactsVersion);
  const canUseCache = !refresh;
  const cachedMetrics = canUseCache ? readPnlCache(cacheKey) : null;
  if (cachedMetrics) {
    return {
      cacheKey,
      cacheHit: true,
      responseBody: {
        success: true,
        month: monthKey,
        range: { from: startDate, to: endDate },
        metrics: cachedMetrics,
        summary: founderMetrics.derivePnlSummary(cachedMetrics, null)
      },
      metrics: cachedMetrics
    };
  }

  const { data, error } = await supabase.rpc("get_founder_pnl_dashboard", {
    p_start_date: startDate,
    p_end_date: endDate
  });
  if (error) throw error;

  const metrics = typeof data === "string" ? JSON.parse(data) : (data || {});
  writePnlCache(cacheKey, metrics);
  return {
    cacheKey,
    cacheHit: false,
    responseBody: {
      success: true,
      month: monthKey,
      range: { from: startDate, to: endDate },
      metrics,
      summary: founderMetrics.derivePnlSummary(metrics, null)
    },
    metrics
  };
}

function buildFounderTargetHistory(rows) {
  const versions = new Map();
  for (const row of rows || []) {
    const key = String(row.effective_from || "");
    if (!key) continue;
    if (!versions.has(key)) {
      versions.set(key, {
        effectiveFrom: row.effective_from,
        effectiveUntil: row.effective_until || null,
        notes: row.notes || "",
        createdByUserId: row.created_by_user_id || null,
        createdByName: row.created_by_name || "",
        createdAt: row.created_at || null,
        updatedAt: row.updated_at || null,
        targets: {}
      });
    }
    const version = versions.get(key);
    version.targets[row.kpi_key] = {
      value: row.target_value,
      direction: row.target_direction
    };
    if (!version.updatedAt || (row.updated_at && String(row.updated_at) > String(version.updatedAt))) {
      version.updatedAt = row.updated_at;
    }
  }
  return Array.from(versions.values()).sort((a, b) => String(b.effectiveFrom).localeCompare(String(a.effectiveFrom)));
}

async function getReportFactsVersion() {
  try {
    const { data, error } = await supabase
      .from("report_order_facts")
      .select("refreshed_at")
      .order("refreshed_at", { ascending: false })
      .limit(1)
      .maybeSingle();

    if (error) {
      logServerError("report-facts/version", error);
      return "unknown";
    }

    return data?.refreshed_at || "empty";
  } catch (err) {
    logServerError("report-facts/version", err);
    return "unknown";
  }
}

async function refreshReportFacts({ orderIds = null, fromDate = null, toDate = null } = {}) {
  const normalizedOrderIds = Array.isArray(orderIds) && orderIds.length ? orderIds : null;
  const { error } = await supabase.rpc("refresh_report_order_facts", {
    p_order_ids: normalizedOrderIds,
    p_from_date: fromDate || null,
    p_to_date: toDate || null
  });
  if (error) throw error;
  clearReportCache();
  clearPnlCache();
}

app.get("/api/reports/agents", requireAuth, requireAnyReportAccess, async (req, res) => {
  try {
    const { data, error } = await supabase
      .from("employee_users")
      .select("id, employee_name, user_role, is_active, cod_report_tags, abc_report_tags")
      .eq("is_active", true)
      .order("is_active", { ascending: false })
      .order("employee_name", { ascending: true });
    if (error) throw error;
    const agents = (data || []).map(e => ({
      id: e.id,
      name: e.employee_name,
      role: e.user_role,
      isActive: e.is_active === true,
      codReportTags: Array.isArray(e.cod_report_tags) ? e.cod_report_tags : [],
      abcReportTags: Array.isArray(e.abc_report_tags) ? e.abc_report_tags : []
    }));
    res.json({ success: true, agents });
  } catch (err) {
    res.status(err.statusCode || 500).json({ success: false, error: err.message });
  }
});

// Team Performance: dashboard RPC
app.get("/api/team-performance/dashboard", requireAuth, requireTeamPerformanceAccess, async (req, res) => {
  const startedAt = Date.now();
  try {
    const start = String(req.query.start_date || "").trim();
    const end   = String(req.query.end_date   || "").trim();
    if (!start || !end || !/^\d{4}-\d{2}-\d{2}$/.test(start) || !/^\d{4}-\d{2}-\d{2}$/.test(end)) {
      return res.status(400).json({ success: false, error: "start_date and end_date required (YYYY-MM-DD)" });
    }
    const { data, error } = await supabase.rpc("get_team_performance_dashboard_v2", {
      p_start_date: start,
      p_end_date:   end
    });
    if (error) {
      if (String(error.code || "") === "57014" || /canceling statement due to statement timeout/i.test(String(error.message || ""))) {
        return res.status(503).json({ success: false, error: "Dashboard query timed out - try a shorter date range" });
      }
      throw error;
    }
    const report = typeof data === "string" ? JSON.parse(data) : (data || {});
    const agentCount = (report.active_users || []).length;
    perfLog("team-performance/dashboard", "get_team_performance_dashboard", startedAt, { start, end, agents: agentCount });
    res.setHeader("Cache-Control", "no-store, no-cache, must-revalidate, proxy-revalidate");
    res.setHeader("Pragma", "no-cache");
    res.json({ success: true, report });
  } catch (err) {
    perfLog("team-performance/dashboard", "error", startedAt, { error: err.message });
    res.status(err.statusCode || 500).json({ success: false, error: err.message });
  }
});

app.post("/api/team-performance/assignments", requireAuth, requireTeamPerformanceOrFounderAccess, async (req, res) => {
  try {
    const assignmentDate = String(req.body?.assignment_date || "").trim();
    const agentUserId = String(req.body?.agent_user_id || "").trim();
    const teamCode = String(req.body?.team_code || "").trim();
    const preserveHistory = req.body?.preserve_history === true;
    const positionIndex = Number.isFinite(Number(req.body?.position_index)) ? Number(req.body.position_index) : 0;

    if (!assignmentDate || !/^\d{4}-\d{2}-\d{2}$/.test(assignmentDate)) {
      return res.status(400).json({ success: false, error: "assignment_date is required" });
    }
    if (!agentUserId || !teamCode) {
      return res.status(400).json({ success: false, error: "agent_user_id and team_code are required" });
    }

    const { data: employee, error: employeeError } = await supabase
      .from("employee_users")
      .select("id, employee_name")
      .eq("id", agentUserId)
      .maybeSingle();
    if (employeeError) throw employeeError;
    if (!employee) {
      return res.status(404).json({ success: false, error: "Agent not found" });
    }

    const assignmentQuery = supabase
      .from("daily_agent_team_assignments")
      .select("id, assignment_date, agent_user_id, agent_name, team_code, position_index, created_at")
      .eq("agent_user_id", agentUserId);
    const { data: existingRows, error: existingError } = (preserveHistory
      ? assignmentQuery.eq("assignment_date", assignmentDate)
      : assignmentQuery.lte("assignment_date", assignmentDate))
      .order("assignment_date", { ascending: false })
      .order("updated_at", { ascending: false })
      .order("id", { ascending: false })
      .limit(1);

    if (existingError) throw existingError;

    const existing = Array.isArray(existingRows) ? existingRows[0] : null;
    if (existing) {
      const { data, error } = await supabase
        .from("daily_agent_team_assignments")
        .update({
          assignment_date: assignmentDate,
          team_code: teamCode,
          position_index: positionIndex,
          agent_name: employee.employee_name,
          updated_at: new Date().toISOString()
        })
        .eq("id", existing.id)
        .select("id, assignment_date, agent_user_id, agent_name, team_code, position_index")
        .single();

      if (error) throw error;
      return res.json({ success: true, assignment: data });
    }

    const { data, error } = await supabase
      .from("daily_agent_team_assignments")
      .insert({
        assignment_date: assignmentDate,
        agent_user_id: agentUserId,
        agent_name: employee.employee_name,
        team_code: teamCode,
        position_index: positionIndex
      })
      .select("id, assignment_date, agent_user_id, agent_name, team_code, position_index")
      .single();

    if (error) {
      if (String(error.code || "") === "23505") {
        return res.status(409).json({ success: false, error: "already in team" });
      }
      throw error;
    }

    res.json({ success: true, assignment: data });
  } catch (err) {
    logServerError("team-performance/assignments:create", err);
    res.status(err.statusCode || 500).json({ success: false, error: err.message });
  }
});

app.patch("/api/team-performance/assignments/:id", requireAuth, requireTeamPerformanceOrFounderAccess, async (req, res) => {
  try {
    const assignmentId = String(req.params.id || "").trim();
    const teamCode = String(req.body?.team_code || "").trim();
    const positionIndex = Number.isFinite(Number(req.body?.position_index)) ? Number(req.body.position_index) : 0;

    if (!assignmentId) {
      return res.status(400).json({ success: false, error: "assignment id is required" });
    }
    if (!teamCode) {
      return res.status(400).json({ success: false, error: "team_code is required" });
    }

    const { data, error } = await supabase
      .from("daily_agent_team_assignments")
      .update({
        team_code: teamCode,
        position_index: positionIndex,
        updated_at: new Date().toISOString()
      })
      .eq("id", assignmentId)
      .select("id, assignment_date, agent_user_id, agent_name, team_code, position_index")
      .single();

    if (error) {
      if (String(error.code || "") === "PGRST116") {
        return res.status(404).json({ success: false, error: "assignment not found" });
      }
      if (String(error.code || "") === "23505") {
        return res.status(409).json({ success: false, error: "already in team" });
      }
      throw error;
    }

    res.json({ success: true, assignment: data });
  } catch (err) {
    logServerError("team-performance/assignments:update", err);
    res.status(err.statusCode || 500).json({ success: false, error: err.message });
  }
});

app.delete("/api/team-performance/assignments/:id", requireAuth, requireTeamPerformanceOrFounderAccess, async (req, res) => {
  try {
    const assignmentId = String(req.params.id || "").trim();
    if (!assignmentId) {
      return res.status(400).json({ success: false, error: "assignment id is required" });
    }

    const { error } = await supabase
      .from("daily_agent_team_assignments")
      .delete()
      .eq("id", assignmentId);

    if (error) throw error;
    res.json({ success: true });
  } catch (err) {
    logServerError("team-performance/assignments:delete", err);
    res.status(err.statusCode || 500).json({ success: false, error: err.message });
  }
});

app.get("/api/incentive-engine/settings", requireAuth, requireFounderDashboardAccess, async (req, res) => {
  try {
    const { monthKey, monthStart } = parseFounderMonthKey(req.query.month);
    const settings = await loadIncentiveSettings(monthStart);
    res.json({ success: true, month: monthKey, settings });
  } catch (err) {
    res.status(err.statusCode || 500).json({ success: false, error: err.message });
  }
});

app.post("/api/incentive-engine/settings", requireAuth, requireFounderDashboardAccess, async (req, res) => {
  try {
    const fromRaw = req.body?.from_month || req.body?.month;
    const toRaw = req.body?.to_month || req.body?.month;
    const monthKeys = expandMonthRange(fromRaw, toRaw);
    const now = new Date().toISOString();
    const basePayload = {
      notes: String(req.body?.notes || "").trim() || null,
      created_by_user_id: req.user?.id || null,
      created_by_name: req.user?.employeeName || null,
      created_at: now,
      updated_by_user_id: req.user?.id || null,
      updated_by_name: req.user?.employeeName || null,
      updated_at: now
    };
    for (const field of INCENTIVE_SETTING_FIELDS) {
      if (Object.prototype.hasOwnProperty.call(req.body || {}, field)) basePayload[field] = parseFounderMoneyValue(req.body[field], field);
    }
    const payloads = monthKeys.map(monthKey => ({ ...basePayload, period_month: `${monthKey}-01` }));
    const { data, error } = await supabase.from("incentive_engine_settings").upsert(payloads, { onConflict: "period_month" }).select("*");
    if (error) throw error;
    res.status(201).json({ success: true, months: monthKeys, settings: normalizeIncentiveSettings(data?.[0]) });
  } catch (err) {
    res.status(err.statusCode || 500).json({ success: false, error: err.message });
  }
});

app.get("/api/incentive-engine/agents", requireAuth, requireFounderDashboardAccess, async (req, res) => {
  try {
    const { data, error } = await supabase
      .from("employee_users")
      .select("id, employee_name")
      .eq("is_active", true)
      .order("employee_name", { ascending: true });
    if (error) throw error;
    res.json({ success: true, agents: (data || []).map(row => ({ id: row.id, name: row.employee_name || "" })) });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

app.get("/api/incentive-engine/report", requireAuth, requireFounderDashboardAccess, async (req, res) => {
  try {
    const monthKeys = expandMonthRange(req.query.from_month, req.query.to_month);
    const months = [];
    for (const monthKey of monthKeys) {
      const { startDate, endDate } = resolveFounderMonthRange(monthKey);
      const rpc = name => supabase.rpc(name, name === "get_ofd_ndr_rto_report"
        ? { p_from_date: startDate, p_to_date: endDate, p_agent_user_id: null, p_agent_mode: "ALL", p_row_limit: 500 }
        : { p_from_date: startDate, p_to_date: endDate, p_agent_user_id: null, p_agent_mode: "ALL" });
      const [settings, dashboardResult, codResult, ofdResult, founderOrdersResult] = await Promise.all([
        loadIncentiveSettings(`${monthKey}-01`),
        supabase.rpc("get_team_performance_dashboard_v2", { p_start_date: startDate, p_end_date: endDate }),
        rpc("get_cod_team_report_v2"),
        rpc("get_ofd_ndr_rto_report"),
        supabase.rpc("get_founder_orders_dashboard", { p_start_date: startDate, p_end_date: endDate })
      ]);
      for (const result of [dashboardResult, codResult, ofdResult, founderOrdersResult]) if (result.error) throw result.error;
      const parse = result => typeof result.data === "string" ? JSON.parse(result.data) : (result.data || {});
      const teamDashboard = parse(dashboardResult);
      const founderOrders = parse(founderOrdersResult);

      // Each ABC agent is judged against their own target, so fetch each roster agent's own
      // totalNetValue (delivered orders only — cancelled/RTO are excluded by the RPC itself).
      const abcRoster = (teamDashboard.teams || []).find(team => team.team_code === "ABC")?.agents || [];
      const abcAgentNetValues = {};
      if (abcRoster.length) {
        const perAgentResults = await Promise.all(abcRoster.map(agent => supabase.rpc("get_abc_team_report_v2", {
          p_from_date: startDate, p_to_date: endDate, p_agent_user_id: agent.agent_user_id, p_agent_mode: "AGENT"
        })));
        perAgentResults.forEach((result, index) => {
          if (result.error) throw result.error;
          abcAgentNetValues[abcRoster[index].agent_user_id] = parse(result)?.summary?.totalNetValue ?? 0;
        });
      }

      // C2P is an individual agent metric. Sum only the C2P counts for agents
      // assigned to the CS+COD incentive roster for this month.
      const csCodRoster = incentiveEngine.unionAgents(teamDashboard.teams || [], ["CS", "COD"]);
      const codAgentC2pCounts = {};
      if (csCodRoster.length) {
        const perAgentResults = await Promise.all(csCodRoster.map(agent => supabase.rpc("get_cod_team_report_v2", {
          p_from_date: startDate,
          p_to_date: endDate,
          p_agent_user_id: agent.agent_user_id,
          p_agent_mode: "AGENT"
        })));
        perAgentResults.forEach((result, index) => {
          if (result.error) throw result.error;
          codAgentC2pCounts[csCodRoster[index].agent_user_id] = parse(result)?.summary?.c2p ?? 0;
        });
      }

      const computed = incentiveEngine.computeIncentiveMonth({
        settings,
        codReport: parse(codResult),
        ofdNdrRtoReport: parse(ofdResult),
        teamDashboard,
        abcAgentNetValues,
        codAgentC2pCounts,
        founderOrders
      });
      months.push({ periodMonth: monthKey, isDefaultSettings: settings.isDefault, settings, ...computed });
    }
    res.setHeader("Cache-Control", "no-store, no-cache, must-revalidate, proxy-revalidate");
    res.json({ success: true, months });
  } catch (err) {
    res.status(err.statusCode || 500).json({ success: false, error: err.message });
  }
});

app.get("/api/reports/operations-summary", requireAuth, requireAnyReportAccess, async (req, res) => {
  const startedAt = Date.now();
  let queryMs = 0;
  let rowCount = 0;
  try {
    const { fromDate, toDate } = resolveReportRange(req.query);
    const { agentMode, agentUserId } = resolveAgentFilter(req.query.agent);

    const queryStartedAt = Date.now();
    const { data, error } = await supabase.rpc("get_report_summary", {
      p_from_date: fromDate,
      p_to_date: toDate,
      p_agent_user_id: agentMode === "AGENT" ? agentUserId : null,
      p_agent_mode: agentMode
    });
    queryMs = Date.now() - queryStartedAt;

    if (error) {
      console.error("get_report_summary failed", error);
      return res.status(500).json({ success: false, error: error.message || "Failed to load summary", supabase_error: error });
    }

    const report = typeof data === "string" ? JSON.parse(data) : (data || {});
    rowCount = Array.isArray(report.dailyTrend) ? report.dailyTrend.length : 0;
    applyReportCache(req, res);
    res.json({ success: true, range: { from: fromDate, to: toDate }, agent: { mode: agentMode, id: agentUserId }, report });
  } catch (err) {
    res.status(err.statusCode || 500).json({ success: false, error: err.message });
  } finally {
    logReportTiming("operations-summary", startedAt, queryMs, rowCount);
  }
});

app.get("/api/reports/agent-performance", requireAuth, requireOpsReportAccess, async (req, res) => {
  const startedAt = Date.now();
  let queryMs = 0;
  let rowCount = 0;
  try {
    const { fromDate, toDate } = resolveReportRange(req.query);
    const { agentMode, agentUserId } = resolveAgentFilter(req.query.agent);

    const queryStartedAt = Date.now();
    const { data, error } = await supabase.rpc("get_agent_performance_report", {
      p_from_date: fromDate,
      p_to_date: toDate,
      p_agent_user_id: agentMode === "AGENT" ? agentUserId : null,
      p_agent_mode: agentMode
    });
    queryMs = Date.now() - queryStartedAt;

    if (error) {
      console.error("get_agent_performance_report failed", error);
      return res.status(500).json({ success: false, error: error.message || "Failed to load agent performance", supabase_error: error });
    }

    const rows = (data || []).map(r => ({
      agentId: r.agent_id,
      agentName: r.agent_name,
      role: r.role,
      inactive: r.inactive === true,
      totalNdr: Number(r.total_ndr || 0),
      ndrDelivered: Number(r.ndr_delivered || 0),
      ndrRto: Number(r.ndr_rto || 0),
      totalOfd: Number(r.total_ofd || 0),
      ofdDelivered: Number(r.ofd_delivered || 0),
      ofdNdr: Number(r.ofd_ndr || 0),
      ofdRto: Number(r.ofd_rto || 0),
      totalRto: Number(r.total_rto || 0),
      rtoManualDispatch: Number(r.rto_manual_dispatch || 0),
      rtoNewOrder: Number(r.rto_new_order || 0),
      rtoRecovery: Number(r.rto_recovery || 0),
      recoveryPct: Number(r.recovery_pct || 0)
    }));
    rowCount = rows.length;
    applyReportCache(req, res);
    res.json({ success: true, range: { from: fromDate, to: toDate }, agent: { mode: agentMode, id: agentUserId }, rows });
  } catch (err) {
    res.status(err.statusCode || 500).json({ success: false, error: err.message });
  } finally {
    logReportTiming("agent-performance", startedAt, queryMs, rowCount);
  }
});

app.get("/api/reports/recent-transitions", requireAuth, requireOfdNdrRtoReportAccess, async (req, res) => {
  const startedAt = Date.now();
  let queryMs = 0;
  let rowCount = 0;
  try {
    const { fromDate, toDate } = resolveReportRange(req.query);
    const { agentMode, agentUserId } = resolveAgentFilter(req.query.agent);

    const queryStartedAt = Date.now();
    const { data, error } = await supabase.rpc("get_recent_transitions_report", {
      p_from_date: fromDate,
      p_to_date: toDate,
      p_agent_user_id: agentMode === "AGENT" ? agentUserId : null,
      p_agent_mode: agentMode,
      p_limit: 50
    });
    queryMs = Date.now() - queryStartedAt;

    if (error) {
      console.error("get_recent_transitions_report failed", error);
      return res.status(500).json({ success: false, error: error.message || "Failed to load recent transitions", supabase_error: error });
    }

    const rows = (data || []).map(r => ({
      date: r.date,
      orderId: r.order_id,
      agent: r.agent,
      previousStage: r.previous_stage,
      currentStage: r.current_stage,
      transition: r.transition,
      awb: r.awb,
      orderValue: r.order_value
    }));
    rowCount = rows.length;
    applyReportCache(req, res);
    res.json({ success: true, range: { from: fromDate, to: toDate }, agent: { mode: agentMode, id: agentUserId }, rows });
  } catch (err) {
    res.status(err.statusCode || 500).json({ success: false, error: err.message });
  } finally {
    logReportTiming("recent-transitions", startedAt, queryMs, rowCount);
  }
});

app.get("/api/reports/operations", requireAuth, requireOpsReportAccess, async (req, res) => {
  const startedAt = Date.now();
  let queryMs = 0;
  let rowCount = 0;
  try {
    const { fromDate, toDate } = resolveReportRange(req.query);
    const { agentMode, agentUserId } = resolveAgentFilter(req.query.agent);
    const { page, pageSize } = resolvePreviewPaging(req.query);

    const queryStartedAt = Date.now();
    const { data, error } = await supabase.rpc("get_operations_report", {
      p_from_date: fromDate,
      p_to_date: toDate,
      p_agent_user_id: agentMode === "AGENT" ? agentUserId : null,
      p_agent_mode: agentMode,
      p_preview_page: page,
      p_preview_page_size: pageSize
    });
    queryMs = Date.now() - queryStartedAt;

    if (error) {
      console.error("get_operations_report failed", error);
      return res.status(500).json({
        success: false,
        error: error.message || "Failed to load report",
        supabase_error: error
      });
    }

    const report = typeof data === "string" ? JSON.parse(data) : (data || {});
    rowCount = Array.isArray(report.recentTransitions) ? report.recentTransitions.length : 0;

    if (String(req.query.refresh || "") === "1") {
      res.setHeader("Cache-Control", "no-store");
    } else {
      res.setHeader("Cache-Control", "private, max-age=30");
    }

    res.json({ success: true, range: { from: fromDate, to: toDate }, agent: { mode: agentMode, id: agentUserId }, report });
  } catch (err) {
    res.status(err.statusCode || 500).json({ success: false, error: err.message });
  } finally {
    logReportTiming("operations", startedAt, queryMs, rowCount);
  }
});

app.get("/api/reports/cod-team", requireAuth, requireCodReportAccess, async (req, res) => {
  const startedAt = Date.now();
  let queryMs = 0;
  let rowCount = 0;
  try {
    const { fromDate, toDate } = resolveReportRange(req.query);
    const { agentMode, agentUserId } = resolveAgentFilter(req.query.agent);
    const factsVersion = await getReportFactsVersion();
    const cacheKey = buildReportCacheKey("cod-team", { fromDate, toDate, agentMode, agentUserId, factsVersion });
    const canUseCache = String(req.query.refresh || "") !== "1";

    if (canUseCache) {
      const cached = readReportCache(cacheKey);
      if (cached) {
        rowCount = Array.isArray(cached.report?.dailyTrend) ? cached.report.dailyTrend.length : 0;
        applyReportCache(req, res);
        res.setHeader("X-Report-Cache", "HIT");
        return res.json(cached);
      }
    }

    const queryStartedAt = Date.now();
    const { data, error } = await supabase.rpc("get_cod_team_report_v2", {
      p_from_date: fromDate,
      p_to_date: toDate,
      p_agent_user_id: agentMode === "AGENT" ? agentUserId : null,
      p_agent_mode: agentMode
    });
    queryMs = Date.now() - queryStartedAt;

    if (error) {
      console.error("get_cod_team_report_v2 failed", error);
      return res.status(500).json({
        success: false,
        error: error.message || "Failed to load COD team report",
        supabase_error: error
      });
    }

    const report = typeof data === "string" ? JSON.parse(data) : (data || {});
    rowCount = Array.isArray(report.dailyTrend) ? report.dailyTrend.length : 0;
    const responseBody = {
      success: true,
      range: { from: fromDate, to: toDate },
      agent: { mode: agentMode, id: agentUserId },
      report
    };
    applyReportCache(req, res);
    if (canUseCache) {
      writeReportCache(cacheKey, responseBody);
      res.setHeader("X-Report-Cache", "MISS");
    }
    res.json(responseBody);
  } catch (err) {
    res.status(err.statusCode || 500).json({ success: false, error: err.message });
  } finally {
    logReportTiming("cod-team", startedAt, queryMs, rowCount);
  }
});

app.get("/api/reports/abc-team", requireAuth, requireAbcReportAccess, async (req, res) => {
  const startedAt = Date.now();
  let queryMs = 0;
  let rowCount = 0;
  try {
    const { fromDate, toDate } = resolveReportRange(req.query);
    const { agentMode, agentUserId } = resolveAgentFilter(req.query.agent);
    const factsVersion = await getReportFactsVersion();
    const cacheKey = buildReportCacheKey("abc-team", { fromDate, toDate, agentMode, agentUserId, factsVersion });
    const canUseCache = String(req.query.refresh || "") !== "1";

    if (canUseCache) {
      const cached = readReportCache(cacheKey);
      if (cached) {
        rowCount = Array.isArray(cached.report?.dailyTrend) ? cached.report.dailyTrend.length : 0;
        applyReportCache(req, res);
        res.setHeader("X-Report-Cache", "HIT");
        return res.json(cached);
      }
    }

    const queryStartedAt = Date.now();
    const { data, error } = await supabase.rpc("get_abc_team_report_v2", {
      p_from_date: fromDate,
      p_to_date: toDate,
      p_agent_user_id: agentMode === "AGENT" ? agentUserId : null,
      p_agent_mode: agentMode
    });
    queryMs = Date.now() - queryStartedAt;

    if (error) {
      console.error("get_abc_team_report_v2 failed", error);
      return res.status(500).json({
        success: false,
        error: error.message || "Failed to load ABC team report",
        supabase_error: error
      });
    }

    const report = typeof data === "string" ? JSON.parse(data) : (data || {});
    rowCount = Array.isArray(report.dailyTrend) ? report.dailyTrend.length : 0;
    const responseBody = {
      success: true,
      range: { from: fromDate, to: toDate },
      agent: { mode: agentMode, id: agentUserId },
      report
    };
    applyReportCache(req, res);
    if (canUseCache) {
      writeReportCache(cacheKey, responseBody);
      res.setHeader("X-Report-Cache", "MISS");
    }
    res.json(responseBody);
  } catch (err) {
    res.status(err.statusCode || 500).json({ success: false, error: err.message });
  } finally {
    logReportTiming("abc-team", startedAt, queryMs, rowCount);
  }
});

app.get("/api/reports/ops-team", requireAuth, requireOpsReportAccess, async (req, res) => {
  const startedAt = Date.now();
  let queryMs = 0;
  let rowCount = 0;
  try {
    const { fromDate, toDate } = resolveReportRange(req.query);
    const { agentMode, agentUserId } = resolveAgentFilter(req.query.agent);
    const factsVersion = await getReportFactsVersion();
    const cacheKey = buildReportCacheKey("ops-team", { fromDate, toDate, agentMode, agentUserId, factsVersion });
    const canUseCache = String(req.query.refresh || "") !== "1";

    if (canUseCache) {
      const cached = readReportCache(cacheKey);
      if (cached) {
        rowCount = Array.isArray(cached.report?.dailyTrend) ? cached.report.dailyTrend.length : 0;
        applyReportCache(req, res);
        res.setHeader("X-Report-Cache", "HIT");
        return res.json(cached);
      }
    }

    const queryStartedAt = Date.now();
    const { data, error } = await supabase.rpc("get_ops_team_report", {
      p_from_date: fromDate,
      p_to_date: toDate,
      p_agent_user_id: agentMode === "AGENT" ? agentUserId : null,
      p_agent_mode: agentMode
    });
    queryMs = Date.now() - queryStartedAt;

    if (error) {
      console.error("get_ops_team_report failed", error);
      return res.status(500).json({
        success: false,
        error: error.message || "Failed to load OPS report",
        supabase_error: error
      });
    }

    const report = typeof data === "string" ? JSON.parse(data) : (data || {});
    rowCount = Array.isArray(report.dailyTrend) ? report.dailyTrend.length : 0;
    const responseBody = {
      success: true,
      range: { from: fromDate, to: toDate },
      agent: { mode: agentMode, id: agentUserId },
      report
    };
    applyReportCache(req, res);
    if (canUseCache) {
      writeReportCache(cacheKey, responseBody);
      res.setHeader("X-Report-Cache", "MISS");
    }
    res.json(responseBody);
  } catch (err) {
    res.status(err.statusCode || 500).json({ success: false, error: err.message });
  } finally {
    logReportTiming("ops-team", startedAt, queryMs, rowCount);
  }
});

app.get("/api/reports/ofd-ndr-rto", requireAuth, requireOfdNdrRtoReportAccess, async (req, res) => {
  const startedAt = Date.now();
  let queryMs = 0;
  let rowCount = 0;
  try {
    const { fromDate, toDate } = resolveReportRange(req.query);
    const { agentMode, agentUserId } = resolveAgentFilter(req.query.agent);
    const factsVersion = await getReportFactsVersion();
    const cacheKey = buildReportCacheKey("ofd-ndr-rto", { fromDate, toDate, agentMode, agentUserId, factsVersion });
    const canUseCache = String(req.query.refresh || "") !== "1";

    if (canUseCache) {
      const cached = readReportCache(cacheKey);
      if (cached) {
        rowCount = Array.isArray(cached.report?.rows) ? cached.report.rows.length : 0;
        applyReportCache(req, res);
        res.setHeader("X-Report-Cache", "HIT");
        return res.json(cached);
      }
    }

    const queryStartedAt = Date.now();
    const { data, error } = await supabase.rpc("get_ofd_ndr_rto_report", {
      p_from_date: fromDate,
      p_to_date: toDate,
      p_agent_user_id: agentMode === "AGENT" ? agentUserId : null,
      p_agent_mode: agentMode,
      p_row_limit: 500
    });
    queryMs = Date.now() - queryStartedAt;

    if (error) {
      console.error("get_ofd_ndr_rto_report failed", error);
      return res.status(500).json({
        success: false,
        error: error.message || "Failed to load OFD/NDR/RTO report",
        supabase_error: error
      });
    }

    const report = typeof data === "string" ? JSON.parse(data) : (data || {});
    rowCount = Array.isArray(report.rows) ? report.rows.length : 0;
    const responseBody = {
      success: true,
      range: { from: fromDate, to: toDate },
      agent: { mode: agentMode, id: agentUserId },
      report
    };
    applyReportCache(req, res);
    if (canUseCache) {
      writeReportCache(cacheKey, responseBody);
      res.setHeader("X-Report-Cache", "MISS");
    }
    res.json(responseBody);
  } catch (err) {
    res.status(err.statusCode || 500).json({ success: false, error: err.message });
  } finally {
    logReportTiming("ofd-ndr-rto", startedAt, queryMs, rowCount);
  }
});

app.get("/api/founder/orders", requireAuth, requireFounderDashboardAccess, async (req, res) => {
  const startedAt = Date.now();
  let queryMs = 0;
  let rowCount = 0;
  try {
    const { fromDate, toDate } = resolveReportRange(req.query);
    const factsVersion = await getReportFactsVersion();
    const cacheKey = buildReportCacheKey("founder-orders", {
      fromDate,
      toDate,
      agentMode: "ALL",
      agentUserId: null,
      factsVersion
    });
    const canUseCache = String(req.query.refresh || "") !== "1";

    if (canUseCache) {
      const cached = readReportCache(cacheKey);
      if (cached) {
        rowCount = Number(cached?.dashboard?.orderVolume?.totalOrders || 0);
        applyReportCache(req, res);
        res.setHeader("X-Report-Cache", "HIT");
        return res.json(cached);
      }
    }

    const queryStartedAt = Date.now();
    const { data, error } = await supabase.rpc("get_founder_orders_dashboard", {
      p_start_date: fromDate,
      p_end_date: toDate
    });
    queryMs = Date.now() - queryStartedAt;

    if (error) {
      console.error("get_founder_orders_dashboard failed", error);
      return res.status(isStatementTimeoutError(error) ? 504 : 500).json({
        success: false,
        error: isStatementTimeoutError(error)
          ? "Founder dashboard query timed out for this range."
          : (error.message || "Failed to load founder orders dashboard"),
        supabase_error: error
      });
    }

    const dashboard = typeof data === "string" ? JSON.parse(data) : (data || {});
    rowCount = Number(dashboard?.orderVolume?.totalOrders || 0);
    applyReportCache(req, res);
    const responseBody = {
      success: true,
      range: { from: fromDate, to: toDate },
      dashboard
    };
    writeReportCache(cacheKey, responseBody);
    res.setHeader("X-Report-Cache", "MISS");
    res.json(responseBody);
  } catch (err) {
    res.status(err.statusCode || 500).json({ success: false, error: err.message });
  } finally {
    logReportTiming("founder-orders", startedAt, queryMs, rowCount);
  }
});

app.get("/api/founder/products", requireAuth, requireFounderDashboardAccess, async (req, res) => {
  const startedAt = Date.now();
  let queryMs = 0;
  let rowCount = 0;
  try {
    const { fromDate, toDate } = resolveReportRange(req.query);
    const factsVersion = await getReportFactsVersion();
    const cacheKey = buildReportCacheKey("founder-products", {
      fromDate,
      toDate,
      agentMode: "ALL",
      agentUserId: null,
      factsVersion
    });
    const canUseCache = String(req.query.refresh || "") !== "1";

    if (canUseCache) {
      const cached = readReportCache(cacheKey);
      if (cached) {
        rowCount = Array.isArray(cached?.dashboard?.skuSales) ? cached.dashboard.skuSales.length : 0;
        applyReportCache(req, res);
        res.setHeader("X-Report-Cache", "HIT");
        return res.json(cached);
      }
    }

    const queryStartedAt = Date.now();
    const { data, error } = await supabase.rpc("get_founder_products_dashboard", {
      p_start_date: fromDate,
      p_end_date: toDate,
      p_force_refresh: String(req.query.refresh || "") === "1"
    });
    queryMs = Date.now() - queryStartedAt;

    if (error) {
      console.error("get_founder_products_dashboard failed", error);
      return res.status(isStatementTimeoutError(error) ? 504 : 500).json({
        success: false,
        error: isStatementTimeoutError(error)
          ? "Founder products query timed out for this range."
          : (error.message || "Failed to load founder products dashboard"),
        supabase_error: error
      });
    }

    const dashboard = typeof data === "string" ? JSON.parse(data) : (data || {});
    rowCount = Array.isArray(dashboard?.skuSales) ? dashboard.skuSales.length : 0;
    applyReportCache(req, res);
    const responseBody = {
      success: true,
      range: { from: fromDate, to: toDate },
      dashboard
    };
    writeReportCache(cacheKey, responseBody);
    res.setHeader("X-Report-Cache", "MISS");
    res.json(responseBody);
  } catch (err) {
    res.status(err.statusCode || 500).json({ success: false, error: err.message });
  } finally {
    logReportTiming("founder-products", startedAt, queryMs, rowCount);
  }
});

app.get("/api/founder/customers", requireAuth, requireFounderDashboardAccess, async (req, res) => {
  const startedAt = Date.now();
  let queryMs = 0;
  let rowCount = 0;
  try {
    const { fromDate, toDate } = resolveReportRange(req.query);
    const refresh = String(req.query.refresh || "") === "1";
    const factsVersion = await getReportFactsVersion();
    const queryStartedAt = Date.now();
    const [snapshot, pnlSnapshot] = await Promise.all([
      loadFounderCustomersDashboardSnapshot({
        fromDate,
        toDate,
        refresh,
        factsVersion
      }),
      loadFounderPnlSnapshot({
        monthKey: `range:${fromDate}:${toDate}`,
        startDate: fromDate,
        endDate: toDate,
        refresh,
        factsVersion
      })
    ]);
    queryMs = Date.now() - queryStartedAt;
    const summary = founderMetrics.derivePnlSummary(pnlSnapshot?.metrics || {}, null);
    const aov = summary?.calculations?.aov;
    const dashboard = {
      ...(snapshot?.dashboard || {}),
      totals: {
        ...((snapshot?.dashboard && snapshot.dashboard.totals) || {}),
        avgOrderValue: Number.isFinite(aov)
          ? Number(aov.toFixed(2))
          : null
      },
      reconciliation: {
        ...((snapshot?.dashboard && snapshot.dashboard.reconciliation) || {}),
        aovSource: "pnl"
      }
    };
    const responseBody = {
      ...(snapshot?.responseBody || {}),
      dashboard
    };
    rowCount = Number(dashboard?.totals?.totalCustomers || 0);
    applyReportCache(req, res);
    res.setHeader("X-Report-Cache", snapshot.cacheHit ? "HIT" : "MISS");
    res.json(responseBody);
  } catch (err) {
    res.status(isStatementTimeoutError(err) ? 504 : (err.statusCode || 500)).json({
      success: false,
      error: isStatementTimeoutError(err)
        ? "Founder customers query timed out for this range."
        : err.message,
      supabase_error: err
    });
  } finally {
    logReportTiming("founder-customers", startedAt, queryMs, rowCount);
  }
});

app.get("/api/founder/monthly-inputs", requireAuth, requireFounderDashboardAccess, async (req, res) => {
  try {
    const { monthKey, monthStart } = parseFounderMonthKey(req.query.month || reportEngine.todayIst().slice(0, 7));
    const { data, error } = await supabase
      .from("founder_monthly_inputs")
      .select("*")
      .eq("period_month", monthStart)
      .maybeSingle();

    if (error) throw error;

    res.json({
      success: true,
      month: monthKey,
      inputs: normalizeFounderMonthlyInputsRow(data)
    });
  } catch (err) {
    res.status(err.statusCode || 500).json({ success: false, error: err.message });
  }
});

app.get("/api/founder/pnl", requireAuth, requireFounderDashboardAccess, async (req, res) => {
  try {
    const { monthKey } = parseFounderMonthKey(req.query.month || reportEngine.todayIst().slice(0, 7));
    const { startDate, endDate } = resolveFounderMonthRange(monthKey);
    const [pnlSnapshot, inputs] = await Promise.all([
      loadFounderPnlSnapshot({
        monthKey,
        startDate,
        endDate,
        refresh: String(req.query.refresh || "") === "1"
      }),
      loadFounderMonthlyInputs(monthKey)
    ]);
    const metrics = pnlSnapshot.metrics || {};
    const summary = founderMetrics.derivePnlSummary(metrics, inputs);
    const responseBody = {
      success: true,
      month: monthKey,
      range: { from: startDate, to: endDate },
      metrics,
      summary,
      inputs
    };
    res.setHeader("Cache-Control", "no-store, no-cache, must-revalidate, proxy-revalidate");
    res.setHeader("Pragma", "no-cache");
    res.json(responseBody);
  } catch (err) {
    res.status(err.statusCode || 500).json({ success: false, error: err.message });
  }
});

app.get("/api/founder/marketing", requireAuth, requireFounderDashboardAccess, async (req, res) => {
  const startedAt = Date.now();
  let queryMs = 0;
  let rowCount = 0;
  try {
    const { monthKey } = parseFounderMonthKey(req.query.month || reportEngine.todayIst().slice(0, 7));
    const { startDate, endDate } = resolveFounderMonthRange(monthKey);
    const refresh = String(req.query.refresh || "") === "1";
    const factsVersion = await getReportFactsVersion();
    const queryStartedAt = Date.now();
    const [pnlResult, customersResult, inputsResult] = await Promise.allSettled([
      loadFounderPnlSnapshot({
        monthKey,
        startDate,
        endDate,
        refresh,
        factsVersion
      }),
      loadFounderCustomersDashboardSnapshot({
        fromDate: startDate,
        toDate: endDate,
        refresh,
        factsVersion
      }),
      loadFounderMonthlyInputs(monthKey)
    ]);
    queryMs = Date.now() - queryStartedAt;

    const pnlSnapshot = pnlResult.status === "fulfilled" ? pnlResult.value : null;
    const customersSnapshot = customersResult.status === "fulfilled" ? customersResult.value : null;
    const inputs = inputsResult.status === "fulfilled" ? inputsResult.value : null;
    const todayIstDateKey = reportEngine.todayIst();
    const summary = founderMetrics.derivePnlSummary(pnlSnapshot?.metrics || {}, inputs);
    const overview = founderMetrics.deriveMarketingOverview({
      inputs,
      customersDashboard: customersSnapshot?.dashboard || null,
      pnlMetrics: pnlSnapshot?.metrics || {},
      pnlSummary: summary,
      monthKey,
      todayIstDateKey
    });
    const failedParts = [];
    if (pnlResult.status === "rejected") failedParts.push("pnl");
    if (customersResult.status === "rejected") failedParts.push("customers");
    if (inputsResult.status === "rejected") failedParts.push("spend");
    overview.hasError = failedParts.length > 0;
    overview.failedParts = failedParts;
    overview.queryState = failedParts.length ? "Partial data" : "Up to date";
    overview.statusText = failedParts.length
      ? `Partial data: failed to load ${failedParts.join(" and ")} for ${monthKey}`
      : !inputs
        ? `No Monthly Inputs row saved for ${monthKey}. Spend-derived metrics are unavailable until values are saved.`
        : overview.spendBasis?.prorated
        ? `ROAS/CAC use spend prorated to ${overview.spendBasis.daysElapsed} of ${overview.spendBasis.daysInMonth} days.`
        : `Month: ${monthKey}`;
    rowCount = Number(customersSnapshot?.dashboard?.totals?.totalCustomers || 0);

    res.setHeader("Cache-Control", "no-store, no-cache, must-revalidate, proxy-revalidate");
    res.setHeader("Pragma", "no-cache");
    res.json({
      success: true,
      month: monthKey,
      range: { from: startDate, to: endDate },
      overview
    });
  } catch (err) {
    res.status(err.statusCode || 500).json({ success: false, error: err.message });
  } finally {
    logReportTiming("founder-marketing", startedAt, queryMs, rowCount);
  }
});

app.post("/api/founder/monthly-inputs", requireAuth, requireFounderDashboardAccess, async (req, res) => {
  try {
    const { monthKey, monthStart } = parseFounderMonthKey(req.body?.month);
    const notes = String(req.body?.notes || "").trim() || null;
    const now = new Date().toISOString();

    const payload = {
      period_month: monthStart,
      notes,
      created_by_user_id: req.user?.id || null,
      created_by_name: req.user?.employeeName || null,
      created_at: now,
      updated_by_user_id: req.user?.id || null,
      updated_by_name: req.user?.employeeName || null,
      updated_at: now
    };

    for (const [key, column] of FOUNDER_MONTHLY_INPUT_FIELDS) {
      payload[column] = parseFounderMoneyValue(req.body?.[key], key);
    }

    const { data, error } = await supabase
      .from("founder_monthly_inputs")
      .upsert(payload, { onConflict: "period_month" })
      .select("*")
      .single();

    if (error) throw error;

    res.status(201).json({
      success: true,
      month: monthKey,
      inputs: normalizeFounderMonthlyInputsRow(data)
    });
  } catch (err) {
    res.status(err.statusCode || 500).json({ success: false, error: err.message });
  }
});

app.get("/api/founder/orders/targets/history", requireAuth, requireFounderDashboardAccess, async (req, res) => {
  try {
    const limit = Math.min(Math.max(parseInt(req.query.limit, 10) || 24, 1), 120);
    const { data, error } = await supabase
      .from("founder_dashboard_targets")
      .select("kpi_key, target_value, target_direction, effective_from, effective_until, notes, created_by_user_id, created_by_name, created_at, updated_at")
      .eq("dashboard_name", "ORDERS")
      .order("effective_from", { ascending: false })
      .order("created_at", { ascending: false })
      .limit(limit * 3);

    if (error) throw error;

    res.json({
      success: true,
      history: buildFounderTargetHistory(data).slice(0, limit)
    });
  } catch (err) {
    res.status(err.statusCode || 500).json({ success: false, error: err.message });
  }
});

app.post("/api/founder/orders/targets", requireAuth, requireFounderDashboardAccess, async (req, res) => {
  try {
    const effectiveFrom = String(req.body?.effectiveFrom || "").trim();
    if (!isValidDateKey(effectiveFrom)) {
      return res.status(400).json({ success: false, error: "Valid effectiveFrom date is required" });
    }

    const deliveredTarget = parseFounderTargetValue(req.body?.deliveredTarget, "deliveredTarget");
    const cancelledTarget = parseFounderTargetValue(req.body?.cancelledTarget, "cancelledTarget");
    const rtoTarget = parseFounderTargetValue(req.body?.rtoTarget, "rtoTarget");
    const notes = String(req.body?.notes || "").trim() || null;

    const { data, error } = await supabase.rpc("save_founder_orders_targets", {
      p_effective_from: effectiveFrom,
      p_delivered_target: deliveredTarget,
      p_cancelled_target: cancelledTarget,
      p_rto_target: rtoTarget,
      p_notes: notes,
      p_created_by_user_id: req.user?.id || null,
      p_created_by_name: req.user?.employeeName || null
    });

    if (error) {
      const statusCode = /effective_from/i.test(String(error.message || "")) ? 400 : 500;
      return res.status(statusCode).json({
        success: false,
        error: error.message || "Failed to save founder dashboard targets",
        supabase_error: error
      });
    }

    clearReportCache();
    res.status(201).json({
      success: true,
      result: typeof data === "string" ? JSON.parse(data) : (data || {})
    });
  } catch (err) {
    res.status(err.statusCode || 500).json({ success: false, error: err.message });
  }
});

// ---- Daily NDR Work Report (CSV export, FULL permission) ----

const NDR_CSV_COLUMNS = ["Date", "Order ID", "AWB", "Current Status", "Remarks", "Notes"];

function csvEscape(value) {
  const s = String(value ?? "");
  return `"${s.replace(/"/g, '""')}"`;
}

function formatCsvDate(isoDate) {
  if (!ISO_DATE.test(String(isoDate || ""))) return String(isoDate || "");
  const [y, m, d] = isoDate.split("-");
  return `${d}-${m}-${y}`;
}

function buildNdrCsv(records) {
  const lines = [NDR_CSV_COLUMNS.map(csvEscape).join(",")];
  for (const r of records) {
    // Force AWB to text so Excel does not use scientific notation.
    const awbCell = r.awb ? `="${String(r.awb).replace(/"/g, "")}"` : "";
    lines.push([
      csvEscape(formatCsvDate(r.report_date)),
      csvEscape(r.order_id),
      csvEscape(awbCell),
      csvEscape(r.current_status),
      csvEscape(r.remarks),
      csvEscape(r.notes)
    ].join(","));
  }
  return "\uFEFF" + lines.join("\r\n") + "\r\n";
}

app.get("/api/reports/ndr-work-export", requireAuth, requireOfdNdrRtoReportAccess, async (req, res) => {
  const startedAt = Date.now();
  let queryMs = 0;
  let rowCount = 0;
  try {
    const reportDate = String(req.query.date || reportEngine.todayIst());
    if (!isValidDateKey(reportDate)) {
      return res.status(400).json({ success: false, error: "Valid date is required" });
    }
    const { agentMode, agentUserId } = resolveAgentFilter(req.query.agent);

    const queryStartedAt = Date.now();
    const { data, error } = await supabase.rpc("get_daily_ndr_work_report", {
      p_report_date: reportDate,
      p_agent_user_id: agentMode === "AGENT" ? agentUserId : null,
      p_agent_mode: agentMode
    });
    queryMs = Date.now() - queryStartedAt;

    if (error) {
      console.error("get_daily_ndr_work_report failed", error);
      return res.status(500).json({
        success: false,
        error: error.message || "Export failed",
        supabase_error: error
      });
    }

    const records = Array.isArray(data) ? data : [];
    rowCount = records.length;
    if (records.length === 0) {
      return res.status(404).json({ success: false, error: "No NDR work records found for the selected date." });
    }

    res.setHeader("Content-Type", "text/csv; charset=utf-8");
    res.setHeader("Content-Disposition", `attachment; filename="NDR_Work_Report_${reportDate}.csv"`);
    res.write("\uFEFF" + NDR_CSV_COLUMNS.map(csvEscape).join(",") + "\r\n");
    for (const r of records) {
      const awbCell = r.awb ? `="${String(r.awb).replace(/"/g, "")}"` : "";
      res.write([
        csvEscape(formatCsvDate(r.report_date)),
        csvEscape(r.order_id),
        csvEscape(awbCell),
        csvEscape(r.current_status),
        csvEscape(r.remarks),
        csvEscape(r.notes)
      ].join(",") + "\r\n");
    }
    res.end();
  } catch (err) {
    res.status(err.statusCode || 500).json({ success: false, error: err.message });
  } finally {
    logReportTiming("ndr-work-export", startedAt, queryMs, rowCount);
  }
});

const server = http.createServer(app);
initSocket(server);

if (require.main === module) {
  server.listen(PORT, () => {
    const missingEnvVars = getMissingRequiredEnvVars();
    console.log(`Portal running at http://localhost:${PORT}`);
    if (missingEnvVars.length) {
      console.error("[startup] Missing required environment variables:", missingEnvVars.join(", "));
    }
    console.log("[startup]", {
      frontendDir: FRONTEND_DIR,
      frontendDirExists: fs.existsSync(FRONTEND_DIR),
      nodeEnv: process.env.NODE_ENV || "",
      hasSupabaseUrl: Boolean(process.env.SUPABASE_URL),
      hasSupabaseServiceRoleKey: Boolean(process.env.SUPABASE_SERVICE_ROLE_KEY),
      hasJwtSecret: Boolean(process.env.JWT_SECRET)
    });
  });
}

app.founderDashboardUiMode = founderDashboardUiMode;
module.exports = app;

