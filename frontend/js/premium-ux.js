(function () {
  const prefersReducedMotion = window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  let currentUserPromise = null;

  function ensureToastStack() {
    let stack = document.querySelector(".ux-toast-stack");
    if (!stack) {
      stack = document.createElement("div");
      stack.className = "ux-toast-stack";
      document.body.appendChild(stack);
    }
    return stack;
  }

  function toast(message, type = "info", timeout = 2600) {
    const stack = ensureToastStack();
    const node = document.createElement("div");
    node.className = `ux-toast ${type}`;
    node.textContent = message;
    stack.appendChild(node);
    window.setTimeout(() => {
      node.classList.add("fade-exit");
      window.setTimeout(() => node.remove(), prefersReducedMotion ? 20 : 180);
    }, timeout);
  }

  function setButtonLoading(button, loading, label) {
    if (!button) return;
    if (loading) {
      if (!button.dataset.originalText) {
        button.dataset.originalText = button.innerHTML;
        button.style.width = `${Math.ceil(button.getBoundingClientRect().width)}px`;
      }
      button.disabled = true;
      button.classList.add("btn-loading");
      button.setAttribute("data-loading-text", label || "Loading...");
      return;
    }

    button.disabled = false;
    button.classList.remove("btn-loading");
    button.removeAttribute("data-loading-text");
    if (button.dataset.originalText) {
      button.innerHTML = button.dataset.originalText;
      delete button.dataset.originalText;
    }
    button.style.width = "";
  }

  function ensureOverlay(container) {
    if (!container) return null;
    container.classList.add("loading-shell");
    let overlay = container.querySelector(".page-loading-overlay");
    if (!overlay) {
      overlay = document.createElement("div");
      overlay.className = "page-loading-overlay";
      overlay.innerHTML = `<span class="spinner"></span><span class="overlay-label">Loading...</span>`;
      container.appendChild(overlay);
    }
    return overlay;
  }

  function setSectionLoading(container, loading, message) {
    if (!container) return;
    const overlay = ensureOverlay(container);
    const label = overlay && overlay.querySelector(".overlay-label");
    if (label) label.textContent = message || "Loading...";
    container.classList.toggle("is-loading", Boolean(loading));
  }

  function animateRemoval(element) {
    if (!element) return Promise.resolve();
    return new Promise(resolve => {
      element.classList.add("fade-exit");
      window.setTimeout(resolve, prefersReducedMotion ? 20 : 180);
    });
  }

  function setModalOpenState(isOpen) {
    document.body.classList.toggle("modal-open", Boolean(isOpen));
  }

  function apiUrl(pathname) {
    const path = String(pathname || "");
    return path.startsWith("/") ? path : `/${path}`;
  }

  function apiFetch(pathname, options = {}) {
    return window.fetch(apiUrl(pathname), {
      credentials: "include",
      ...options
    });
  }

  // JSON-level fetch: merges a JSON Content-Type, parses the body text-first
  // (falling back to an error object on invalid JSON), and throws on a
  // non-2xx response or an explicit { success: false } payload.
  async function apiJson(pathname, options = {}) {
    const response = await apiFetch(pathname, {
      headers: { "Content-Type": "application/json", ...(options.headers || {}) },
      ...options
    });
    const text = await response.text();
    let data = {};
    try {
      data = text ? JSON.parse(text) : {};
    } catch {
      data = { success: false, error: text || "Invalid server response" };
    }
    if (!response.ok || data.success === false) {
      const message = data.error || `Request failed (${response.status})`;
      const error = new Error(message);
      error.status = response.status;
      throw error;
    }
    return data;
  }

  // GET /api/auth/me -> user object, or null if unauthenticated/unreachable.
  // Never redirects, never throws.
  async function fetchCurrentUser() {
    if (currentUserPromise) return currentUserPromise;
    currentUserPromise = (async () => {
    try {
      const res = await apiFetch("/api/auth/me");
      const result = await res.json();
      if (!res.ok || !result.success) return null;
      return result.user || null;
    } catch {
      return null;
    }
    })();
    return currentUserPromise;
  }

  // Show/hide the shared nav links based on the current user's permissions.
  function applyNavAccess(user) {
    if (!user) return;
    const canViewInstagram = user.instagramCreatorViewAccess !== undefined
      ? user.instagramCreatorViewAccess === true
      : user.instagramCreatorAccess === true;
    const canSeeInstagram = user.userRole === "ADMIN" || canViewInstagram;
    if (user.userRole !== "ADMIN" && canViewInstagram) {
      document.querySelectorAll(".app-nav__links a").forEach(el => {
        el.style.display = el.classList.contains("app-nav__influencer-tab") ? "" : "none";
      });
      return;
    }
    document.querySelectorAll(".app-nav__influencer-tab").forEach(el => {
      el.style.display = canSeeInstagram ? "" : "none";
    });
    document.querySelectorAll('.app-nav__links a[href="/index.html"]').forEach(el => el.style.display = user.uploadPortalAccess ? "" : "none");
    document.querySelectorAll('a[href="/work.html"]').forEach(el => el.style.display = user.ndrOfdRtoAccess ? "" : "none");
    document.querySelectorAll('a[href="/ops-workspace.html"]').forEach(el => el.style.display = user.opsWorkspaceAccess ? "" : "none");
    document.querySelectorAll('a[href="/cod-confirmation.html"]').forEach(el => el.style.display = user.codWorkspaceAccess ? "" : "none");
    document.querySelectorAll('a[href="/abc-workspace.html"]').forEach(el => el.style.display = user.abcWorkspaceAccess ? "" : "none");
    document.querySelectorAll('a[href="/cs-workspace.html"]').forEach(el => el.style.display = user.csWorkspaceAccess ? "" : "none");
    document.querySelectorAll('a[href="/report.html"]').forEach(el => el.style.display = (user.codReportAccess || user.abcReportAccess || user.opsReportAccess || user.ofdNdrRtoReportAccess || user.teamPerformanceAccess) ? "" : "none");
    document.querySelectorAll(".founder-link").forEach(el => el.style.display = user.founderDashboardAccess ? "" : "none");
    document.querySelectorAll(".users-link").forEach(el => el.style.display = user.userManagementAccess ? "" : "none");
  }

  function firstAvailablePortalUrl(user) {
    if (user?.userRole !== "ADMIN" && (user?.instagramCreatorViewAccess !== undefined ? user.instagramCreatorViewAccess : user?.instagramCreatorAccess)) return "/influencer-followup.html";
    if (user?.ndrOfdRtoAccess) return "/work.html";
    if (user?.opsWorkspaceAccess) return "/ops-workspace.html";
    if (user?.codWorkspaceAccess) return "/cod-confirmation.html";
    if (user?.abcWorkspaceAccess) return "/abc-workspace.html";
    if (user?.csWorkspaceAccess) return "/cs-workspace.html";
    if (user?.uploadPortalAccess) return "/index.html";
    if (user?.codReportAccess || user?.abcReportAccess || user?.opsReportAccess || user?.ofdNdrRtoReportAccess || user?.teamPerformanceAccess) return "/report.html";
    if (user?.founderDashboardAccess) return "/founder-dashboard.html";
    if (user?.userRole === "ADMIN" || (user?.instagramCreatorViewAccess !== undefined ? user.instagramCreatorViewAccess : user?.instagramCreatorAccess)) return "/influencer-followup.html";
    return "/login.html?denied=1";
  }

  function renderIdentityChip(container, user) {
    if (!container || !user) return;
    const name = String(user.employeeName || "Unknown");
    const role = String(user.userRole || "-");
    const initials = name.trim().split(/\s+/).filter(Boolean).map(part => part[0]).join("").slice(0, 2).toUpperCase() || "?";
    container.innerHTML = `<span class="identity-avatar" aria-hidden="true">${escapeHtmlSafe(initials)}</span><span class="identity-meta"><span class="identity-eyebrow">Agent Name</span><span class="identity-name">${escapeHtmlSafe(name)}</span><span class="identity-role">${escapeHtmlSafe(name ? `· ${role}` : "-")}</span></span>`;
  }

  function escapeHtmlSafe(value) {
    return String(value ?? "").replace(/[&<>"']/g, ch => ({"&":"&amp;","<":"&lt;",">":"&gt;","\"":"&quot;","'":"&#39;"}[ch]));
  }

  // For pages whose auth semantics are "fail -> redirect to login, then apply nav".
  async function requireAuth({ redirectTo = "/login.html", applyNav = true } = {}) {
    const user = await fetchCurrentUser();
    if (!user) {
      window.location.href = redirectTo;
      return null;
    }
    if (applyNav) applyNavAccess(user);
    return user;
  }

  // Wire up every .logout-link (or a custom selector) to POST /api/auth/logout
  // then redirect to /login.html regardless of the response.
  function initLogout(selector = ".logout-link") {
    document.querySelectorAll(selector).forEach(link => {
      link.addEventListener("click", async event => {
        event.preventDefault();
        try {
          await apiFetch("/api/auth/logout", { method: "POST" });
        } finally {
          window.location.href = "/login.html";
        }
      });
    });
  }

  function bindDialog(dialog) {
    if (!dialog) return;
    dialog.addEventListener("close", () => setModalOpenState(false));
    dialog.addEventListener("cancel", () => setModalOpenState(false));
    const open = dialog.showModal ? dialog.showModal.bind(dialog) : null;
    if (open) {
      dialog.showModal = function () {
        setModalOpenState(true);
        return open();
      };
    }
  }

  window.PremiumUX = {
    toast,
    // Exported so chat.js can render its richer message popup into the same
    // bottom-right stack; two stacks would overlap each other.
    ensureToastStack,
    setButtonLoading,
    setSectionLoading,
    animateRemoval,
    bindDialog,
    setModalOpenState,
    prefersReducedMotion,
    apiUrl,
    apiFetch,
    apiJson,
    fetchCurrentUser,
    applyNavAccess,
    firstAvailablePortalUrl,
    renderIdentityChip,
    requireAuth,
    initLogout
  };

  window.apiUrl = apiUrl;
  window.apiFetch = apiFetch;

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", highlightActiveNavLink);
  } else {
    highlightActiveNavLink();
  }

  function highlightActiveNavLink() {
    const links = document.querySelectorAll(".app-nav__links a");
    if (!links.length) return;
    const currentPath = window.location.pathname;
    links.forEach(link => {
      const href = link.getAttribute("href");
      const linkPath = href && href.startsWith("/") ? href : `/${href}`;
      if (linkPath === currentPath || linkPath === currentPath + "/") {
        link.classList.add("active");
        link.setAttribute("aria-current", "page");
      } else {
        link.classList.remove("active");
        link.removeAttribute("aria-current");
      }
    });
  }
})();
