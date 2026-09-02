// Shared frontend helpers for the operational workspaces.
// Loaded after premium-ux.js and before each workspace's inline script.
(function () {
  // ---- Generic formatting/escaping utilities -----------------------------
  function escapeHtml(value) {
    return String(value ?? "").replace(/[&<>"']/g, ch => ({
      "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
    }[ch]));
  }

  // Parse a DB timestamp that may be missing an explicit timezone. Naive
  // "YYYY-MM-DD HH:MM:SS" values are treated as UTC so they render correctly.
  function parseDbTimestamp(value) {
    if (!value) return null;
    let raw = value;
    if (typeof raw === "string") {
      raw = raw.trim();
      if (raw && /\d{2}:\d{2}/.test(raw) && !/[zZ]$/.test(raw) && !/[+-]\d{2}:?\d{2}$/.test(raw)) {
        raw = raw.replace(" ", "T") + "Z";
      }
    }
    const date = new Date(raw);
    return Number.isNaN(date.getTime()) ? null : date;
  }

  function formatMoney(value) {
    const num = Number(value);
    if (Number.isNaN(num)) return "-";
    return num.toLocaleString("en-IN", { maximumFractionDigits: 2 });
  }

  // dd/mm/yy in IST, built on parseDbTimestamp.
  function formatDate(value) {
    const date = parseDbTimestamp(value);
    if (!date) return value ? String(value) : "-";
    const parts = new Intl.DateTimeFormat("en-GB", {
      timeZone: "Asia/Kolkata",
      day: "2-digit", month: "2-digit", year: "2-digit"
    }).formatToParts(date);
    const get = type => parts.find(p => p.type === type)?.value || "";
    return `${get("day")}/${get("month")}/${get("year")}`;
  }

  // Debounce a function; default matches the workspace pages' most common delay.
  function debounce(fn, delay = 350) {
    let timer;
    const debounced = (...args) => {
      clearTimeout(timer);
      timer = setTimeout(() => fn(...args), delay);
    };
    debounced.cancel = () => {
      clearTimeout(timer);
      timer = undefined;
    };
    return debounced;
  }

  function meetsSearchThreshold(value, minChars = 3) {
    const normalized = String(value ?? "").trim();
    return normalized.length === 0 || normalized.length >= minChars;
  }

  function normalizeBoolean(value) {
    if (typeof value === "boolean") return value;
    const text = String(value ?? "").trim().toLowerCase();
    return text === "true" || text === "t" || text === "yes" || text === "1";
  }

  // ---- Shared order-date sort direction -----------------------------------
  // One preference shared across every workspace so the chosen direction is
  // consistent wherever the agent goes. Defaults to oldest-first ('asc').
  const SORT_DIR_KEY = "glasafe.sortDir";

  function getSortDir() {
    try {
      return localStorage.getItem(SORT_DIR_KEY) === "desc" ? "desc" : "asc";
    } catch (_) {
      return "asc";
    }
  }

  function setSortDir(dir) {
    const normalized = dir === "desc" ? "desc" : "asc";
    try { localStorage.setItem(SORT_DIR_KEY, normalized); } catch (_) {}
    return normalized;
  }

  // Wire up every [data-sort-toggle] control on the page. onChange(dir) is
  // invoked when the direction actually changes (caller should reset to page 1
  // and reload). Reflects the persisted choice on load.
  function initSortToggle(onChange) {
    const current = getSortDir();
    document.querySelectorAll("[data-sort-toggle]").forEach(group => {
      const buttons = group.querySelectorAll("[data-sort-dir]");
      buttons.forEach(btn => {
        btn.classList.toggle("active", btn.dataset.sortDir === current);
        btn.addEventListener("click", () => {
          const dir = btn.dataset.sortDir === "desc" ? "desc" : "asc";
          if (dir === getSortDir()) return;
          setSortDir(dir);
          buttons.forEach(b => b.classList.toggle("active", b === btn));
          if (typeof onChange === "function") onChange(dir);
        });
      });
    });
  }

  const OPS_REMARK_OPTIONS = [
    "CONFIRMED", "CHECKED", "RESCHEDULED", "REJECTED", "NOT PICKED UP", "DELIVERED",
    "CALL AGAIN", "CUSTOMER DENIED", "REFUND", "REATTEMPT", "ADDRESS ISSUE", "WRONG NUMBER",
    "NEW ORDER CREATED", "MANUALLY DISPATCHED", "DO NOT REDISPATCH", "HOLD", "CLAIMED FROM COURIER"
  ];

  function groupOrderLogsByAction(logs) {
    const groups = new Map();
    (logs || []).forEach(log => {
      const key = log.action_id || `log-${log.id}`;
      if (!groups.has(key)) groups.set(key, { action_id: log.action_id, created_at: log.created_at, agent: log.agent_name, section: log.action_section, changes: [] });
      const group = groups.get(key);
      group.created_at = group.created_at || log.created_at;
      group.agent = group.agent || log.agent_name;
      group.changes.push({ label: log.field_name, value: log.new_value });
    });
    return [...groups.values()].sort((a, b) => (parseDbTimestamp(b.created_at)?.getTime() || 0) - (parseDbTimestamp(a.created_at)?.getTime() || 0));
  }

  function formatHistoryTime(value) {
    const date = parseDbTimestamp(value);
    if (!date) return value ? String(value) : "-";
    return new Intl.DateTimeFormat("en-IN", { timeZone: "Asia/Kolkata", day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit", hour12: true }).format(date);
  }

  function renderHistoryEntries(container, entries) {
    if (!container) return;
    const normalized = (entries || []).map(entry => ({ time: entry.time || entry.timestamp || entry.created_at, tag: entry.tag || entry.action || entry.section, agent: entry.agent || entry.actor || entry.agent_name, changes: entry.changes || [] }));
    if (!normalized.length) { container.innerHTML = '<div class="history-empty">No remark history found.</div>'; return; }
    container.innerHTML = normalized.map(entry => `<div class="workspace-history-entry"><span class="workspace-history-time">${escapeHtml(formatHistoryTime(entry.time))}</span><span class="workspace-history-tag">${escapeHtml(entry.tag || "-")}</span><span class="workspace-history-changes">${entry.changes.map(change => `<span class="workspace-history-change"><b>${escapeHtml(change.label || "Change")}</b><span>→</span>${escapeHtml(String(change.value ?? "-") || "-")}</span>`).join("")}</span><span class="workspace-history-agent">${escapeHtml(entry.agent || "-")}</span></div>`).join("");
  }

  window.WorkspaceUtils = {
    escapeHtml,
    parseDbTimestamp,
    formatMoney,
    formatDate,
    debounce,
    meetsSearchThreshold,
    normalizeBoolean,
    SORT_DIR_KEY,
    getSortDir,
    setSortDir,
    initSortToggle
    ,OPS_REMARK_OPTIONS, groupOrderLogsByAction, formatHistoryTime, renderHistoryEntries
  };
})();
