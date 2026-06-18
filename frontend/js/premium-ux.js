(function () {
  const prefersReducedMotion = window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;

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
    setButtonLoading,
    setSectionLoading,
    animateRemoval,
    bindDialog,
    setModalOpenState,
    prefersReducedMotion,
    apiUrl,
    apiFetch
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
