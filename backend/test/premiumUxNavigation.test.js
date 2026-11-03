const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { JSDOM } = require("jsdom");

const premiumUxSource = fs.readFileSync(path.join(__dirname, "../../frontend/js/premium-ux.js"), "utf8");

function navigationFor(user) {
  const dom = new JSDOM(`
    <a class="app-nav__brand" href="/index.html"><img class="brand-logo" src="/assets/glasafe-logo.png" alt="Glasafe Operations Portal"></a>
    <nav class="app-nav__links">
      <a href="/index.html">Upload</a>
      <a href="/work.html">Work</a>
      <a href="/influencer-followup.html" class="app-nav__influencer-tab">Instagram</a>
      <a href="/founder-dashboard.html" class="founder-link">Founder</a>
    </nav>
  `, { url: "http://localhost:5000/work.html", runScripts: "outside-only" });
  dom.window.eval(premiumUxSource);
  dom.window.PremiumUX.applyNavAccess(user);
  return { dom, links: [...dom.window.document.querySelectorAll(".app-nav__links a")] };
}

test("the Glasafe logo stays visible when Upload access is absent", () => {
  const { dom } = navigationFor({ userRole: "NON_ADMIN", instagramCreatorAccess: false, uploadPortalAccess: false });
  try {
    assert.equal(dom.window.document.querySelector(".app-nav__brand").style.display, "");
    assert.equal(dom.window.document.querySelector('.app-nav__links a[href="/index.html"]').style.display, "none");
  } finally {
    dom.window.close();
  }
});

test("Instagram navigation is hidden from users without creator access", () => {
  const { dom, links } = navigationFor({ userRole: "NON_ADMIN", ndrOfdRtoAccess: true, instagramCreatorAccess: false });
  try {
    assert.equal(links.find(link => link.classList.contains("app-nav__influencer-tab")).style.display, "none");
    assert.equal(links.find(link => link.getAttribute("href") === "/work.html").style.display, "");
  } finally {
    dom.window.close();
  }
});

test("Instagram navigation is visible to creator-enabled non-admin users", () => {
  const { dom, links } = navigationFor({ userRole: "NON_ADMIN", instagramCreatorAccess: true });
  try {
    assert.equal(links.find(link => link.classList.contains("app-nav__influencer-tab")).style.display, "");
    assert.equal(links.find(link => link.getAttribute("href") === "/work.html").style.display, "none");
  } finally {
    dom.window.close();
  }
});

test("Instagram navigation is visible to admins without the creator flag", () => {
  const { dom, links } = navigationFor({ userRole: "ADMIN", instagramCreatorAccess: false, ndrOfdRtoAccess: true });
  try {
    assert.equal(links.find(link => link.classList.contains("app-nav__influencer-tab")).style.display, "");
    assert.equal(links.find(link => link.getAttribute("href") === "/work.html").style.display, "");
  } finally {
    dom.window.close();
  }
});

test("admin fallback navigation includes Instagram when no explicit page permission exists", () => {
  const { dom } = navigationFor({ userRole: "ADMIN", instagramCreatorAccess: false });
  try {
    assert.equal(dom.window.PremiumUX.firstAvailablePortalUrl({ userRole: "ADMIN" }), "/influencer-followup.html");
  } finally {
    dom.window.close();
  }
});
