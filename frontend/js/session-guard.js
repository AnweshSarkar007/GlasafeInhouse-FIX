// Refresh = sign in again, for this tab only.
//
// Loaded synchronously in the <head> of every protected page (never
// login.html), so it runs before the page paints or any page script starts.
// A reload sends the tab to the login page; ordinary navigation (nav links,
// a typed URL, a new tab, Back/Forward) is left alone.
//
// It does NOT call /api/auth/logout: the auth cookie is shared by every tab,
// and other open tabs must keep working. So this is a per-tab lock, not the
// end of the session - closing the browser is what ends that (the auth cookie
// is a session cookie, see setAuthCookie in backend/server.js).
(function () {
  var perf = window.performance;
  var entry = perf && perf.getEntriesByType ? perf.getEntriesByType("navigation")[0] : null;
  var isReload = entry
    ? entry.type === "reload"
    : !!(perf && perf.navigation && perf.navigation.type === 1);
  if (!isReload) return;

  document.documentElement.style.visibility = "hidden";
  // stop() first: it halts parsing so no later page script (data loads, the
  // chat socket) ever runs. Called after replace() it would cancel that
  // navigation instead.
  if (typeof window.stop === "function") window.stop();
  location.replace("/login.html?next=" + encodeURIComponent(location.pathname + location.search));
})();
