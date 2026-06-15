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
    let raw = String(value).trim();
    if (raw && /\d{2}:\d{2}/.test(raw) && !/[zZ]$/.test(raw) && !/[+-]\d{2}:?\d{2}$/.test(raw)) {
      raw = raw.replace(" ", "T") + "Z";
    }
    const date = new Date(raw);
    return Number.isNaN(date.getTime()) ? null : date;
  }

  function formatMoney(value) {
    const num = Number(value);
    if (Number.isNaN(num)) return "-";
    return num.toLocaleString("en-IN", { maximumFractionDigits: 2 });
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

  window.WorkspaceUtils = {
    escapeHtml,
    parseDbTimestamp,
    formatMoney,
    normalizeBoolean,
    SORT_DIR_KEY,
    getSortDir,
    setSortDir,
    initSortToggle
  };
})();
