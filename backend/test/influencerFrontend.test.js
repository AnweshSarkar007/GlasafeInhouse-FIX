const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const http = require("node:http");
const { JSDOM } = require("jsdom");

const pagePath = path.join(__dirname, "../../frontend/influencer-followup.html");
const serverSource = fs.readFileSync(path.join(__dirname, "../server.js"), "utf8");

async function openPage({ saveFails = false, initialCreators = [], creatorDetails = {}, creatorPages = null, followups = [], followupPages = null, splitProfiles = [], workDirectory = [], workDetails = {}, canSaveCreators = true, creatorViewAccess = null, creatorEditAccess = null, creatorDecisionAccess = null, creatorApproachAccess = null, creatorNegotiationAccess = null, creatorExecutionAccess = null, creatorPaymentAccess = null, founderDashboardAccess = false, userRole = "ADMIN", teamNegotiations = [], teamNegotiationsReady = false, paymentSaveResults = [], executionSaveResults = [], creatorListInitiallyOpen = false } = {}) {
  const html = fs.readFileSync(pagePath, "utf8");
  const dom = new JSDOM(html, { url: "http://localhost:5000/influencer-followup.html", runScripts: "outside-only" });
  const { window } = dom;
  const calls = [];
  const stored = [...initialCreators];
  window.fetch = async (url, options) => {
    calls.push({ url, options });
    if (url === "/api/auth/me") return { ok: true, json: async () => ({ success: true, user: { id: "self", employeeName: "Alex", userRole, instagramCreatorAccess: canSaveCreators, instagramCreatorViewAccess: creatorViewAccess === null ? canSaveCreators : creatorViewAccess, instagramCreatorEditAccess: creatorEditAccess === null ? canSaveCreators : creatorEditAccess, instagramCreatorDecisionAccess: creatorDecisionAccess === null ? canSaveCreators : creatorDecisionAccess, instagramCreatorApproachAccess: creatorApproachAccess === null ? canSaveCreators : creatorApproachAccess, instagramCreatorNegotiationAccess: creatorNegotiationAccess === null ? canSaveCreators : creatorNegotiationAccess, instagramCreatorExecutionAccess: creatorExecutionAccess === null ? canSaveCreators : creatorExecutionAccess, instagramCreatorPaymentAccess: creatorPaymentAccess === null ? canSaveCreators : creatorPaymentAccess, founderDashboardAccess } }) };
    if (url.startsWith("/api/creator-profiles?")) {
      const query = new URL(url, "http://localhost").searchParams;
      const offset = Number(query.get("offset") || 0);
      const limit = Number(query.get("limit") || 50);
      return { ok: true, text: async () => JSON.stringify({ success: true, data: splitProfiles.slice(offset, offset + limit), total: splitProfiles.length, hasMore: offset + limit < splitProfiles.length }) };
    }
    if (url === "/api/creator-profiles" && options?.method === "POST") {
      if (saveFails) return { ok: false, status: 503, text: async () => JSON.stringify({ success: false, error: "Creator storage is not ready" }) };
      const profile = { id: "00000000-0000-4000-8000-000000000002", ...JSON.parse(options.body) };
      splitProfiles.unshift(profile);
      return { ok: true, status: 201, text: async () => JSON.stringify({ success: true, data: profile }) };
    }
    if (/^\/api\/creator-profiles\/[^/]+$/.test(url) && options?.method === "PATCH") {
      const id = url.split("/").at(-1);
      const body = JSON.parse(options.body);
      const profile = splitProfiles.find(item => String(item.id) === String(id));
      if (profile) Object.assign(profile, body);
      return { ok: true, text: async () => JSON.stringify({ success: true, data: profile || { id, ...body } }) };
    }
    if (url.startsWith("/api/creator-works?")) {
      const query = new URL(url, "http://localhost").searchParams;
      const offset = Number(query.get("offset") || 0);
      const limit = Number(query.get("limit") || 50);
      const page = workDirectory.slice(offset, offset + limit).map(work => query.get("includeDetails") === "1"
        ? { ...work, work_data: work.work_data || {}, creator: work.creator || splitProfiles.find(profile => profile.id === work.creator_profile_id) || null }
        : work);
      return { ok: true, text: async () => JSON.stringify({ success: true, data: page, total: workDirectory.length, hasMore: offset + page.length < workDirectory.length }) };
    }
    if (/^\/api\/creator-profiles\/[^/]+\/works$/.test(url)) {
      const id = url.split("/")[3];
      const profile = splitProfiles.find(item => String(item.id) === String(id));
      return { ok: true, text: async () => JSON.stringify({ success: true, data: profile?.works || [] }) };
    }
    if (/^\/api\/creator-works\/[^/]+\/history$/.test(url)) {
      const id = url.split("/")[3];
      const selected = workDetails[id] || workDirectory.find(item => item.id === id);
      const profile = selected?.creator || splitProfiles.find(item => String(item.id) === String(selected?.creator_profile_id)) || null;
      const works = profile?.works || workDirectory.filter(item => String(item.creator_profile_id) === String(selected?.creator_profile_id));
      return { ok: true, text: async () => JSON.stringify({ success: true, data: { selected_work_id: id, creator: profile, works } }) };
    }
    if (url === "/api/creator-works/founder-decisions") {
      const queue = workDirectory.filter(work => work.founder_decision === "pending");
      return { ok: true, text: async () => JSON.stringify({ success: true, data: queue }) };
    }
    if (/^\/api\/creator-works\/[^/?]+$/.test(url) && !options?.method) {
      const id = url.split("/").at(-1);
      const work = workDetails[id] || workDirectory.find(item => item.id === id);
      return { ok: true, text: async () => JSON.stringify({ success: true, data: work || null }) };
    }
    if (url === "/api/chat/directory") return { ok: true, text: async () => JSON.stringify({ success: true, data: [{ id: "teammate", employee_name: "Sam" }] }) };
    if (url === "/api/influencers/team-negotiations/availability") return { ok: true, text: async () => JSON.stringify({ success: true, ready: teamNegotiationsReady }) };
    if (url === "/api/influencers/team-negotiations") return { ok: true, text: async () => JSON.stringify({ success: true, data: teamNegotiations }) };
    if (url === "/api/influencers/founder-approval-count") {
      const count = stored.filter(creator => creator.negotiation_decision === "awaiting_founder_confirmation" ||
        (creator.negotiation_decision === "above_closing_rate" && creator.negotiation_next_action === "send_request_to_anshul")).length;
      return { ok: true, text: async () => JSON.stringify({ success: true, data: { count } }) };
    }
    if (url === "/api/influencers/metrics") return { ok: true, text: async () => JSON.stringify({ success: true, data: { total_creators: String(stored.length), total_amount_spent: null, ads_running_currently: null } }) };
    if (url === "/api/influencers/quotation-status/availability") return { ok: true, text: async () => JSON.stringify({ success: true, ready: false }) };
    if (url === "/api/influencers/founder-price/availability") return { ok: true, text: async () => JSON.stringify({ success: true, ready: false }) };
    if (url === "/api/influencers/products") return { ok: true, text: async () => JSON.stringify({ success: true, data: [{ component_name: "Sample Product" }, { component_name: "Travel Kit" }] }) };
    if (url.includes("/team-response") && options?.method === "PATCH") return { ok: true, text: async () => JSON.stringify({ success: true, data: {} }) };
    if (url.startsWith("/api/influencers")) {
      if (url.includes("/ad-rights-invoices/") || url.includes("/payment-documents/") || url.endsWith("/execution-contract")) return { ok: true, text: async () => JSON.stringify({ success: true, data: { url: "https://storage.example.com/signed-payment-document" } }) };
      if (creatorPages && !options?.method && new URL(`http://localhost${url}`).pathname === "/api/influencers") {
        const offset = Number(new URL(`http://localhost${url}`).searchParams.get("offset") || 0);
        const page = creatorPages[offset];
        if (page) return { ok: true, text: async () => JSON.stringify({ success: true, ...page }) };
      }
      if (url.startsWith("/api/influencers/lookup")) {
        const username = new URL(`http://localhost${url}`).searchParams.get("instagram_username");
        const creator = stored.find(item => String(item.instagram_username || "").toLowerCase() === String(username || "").toLowerCase()) || null;
        return { ok: true, text: async () => JSON.stringify({ success: true, data: creator }) };
      }
      if (url.startsWith("/api/influencers/history")) {
        const username = new URL(`http://localhost${url}`).searchParams.get("instagram_username");
        const records = stored.filter(item => String(item.instagram_username || "").toLowerCase() === String(username || "").toLowerCase()).map(item => ({
          ...item,
          paid: Boolean(item.payment_invoice_path),
          paid_video_count: item.payment_invoice_path ? (Array.isArray(item.first_quote?.videos) ? item.first_quote.videos.length : 0) : 0,
          paid_video_amount: item.payment_invoice_path ? String(item.accepted_quotation_price ?? item.quotation ?? "0") : "0.00",
          paid_ad_rights_amount: "0.00",
          paid_total_amount: item.payment_invoice_path ? String(item.total_amount_spent ?? item.accepted_quotation_price ?? item.quotation ?? "0") : "0.00"
        }));
        const paid = records.filter(item => item.paid);
        return { ok: true, text: async () => JSON.stringify({ success: true, data: {
          instagram_username: username, total_records: records.length, paid_records: paid.length,
          total_paid_video_count: paid.reduce((sum, item) => sum + item.paid_video_count, 0),
          total_paid_video_amount: paid.reduce((sum, item) => sum + Number(item.paid_video_amount), 0).toFixed(2),
          total_paid_ad_rights_amount: "0.00",
          total_paid_amount: paid.reduce((sum, item) => sum + Number(item.paid_total_amount), 0).toFixed(2), records
        } }) };
      }
      if (/^\/api\/influencers\/[^/]+$/.test(url) && !options?.method) {
        const id = url.split("/").at(-1);
        const creator = creatorDetails[id] || stored.find(item => url.endsWith(`/${item.id}`)) || stored[0] || null;
        return { ok: true, text: async () => JSON.stringify({ success: true, data: creator ? { payment_ad_rights_invoices: [], ...creator } : null }) };
      }
      if (options?.method === "POST") {
        if (saveFails) return { ok: false, status: 503, text: async () => JSON.stringify({ success: false, error: "Creator storage is not ready" }) };
        const body = JSON.parse(options.body);
        if (url === "/api/influencers") {
          const profile = { id: "00000000-0000-4000-8000-000000000002", ...body.profile };
          stored.unshift(profile);
          return { ok: true, status: 201, text: async () => JSON.stringify({ success: true, data: { profile, followup: body.followup } }) };
        }
        return { ok: true, status: 201, text: async () => JSON.stringify({ success: true, data: { id: "followup-id", ...body } }) };
      }
      if (options?.method === "PATCH" && url.endsWith("/approach")) {
        const body = options.body && typeof options.body.get === "function"
          ? {
              concept_idea: options.body.get("concept_idea"),
              concept_link: options.body.get("concept_link"),
              script_link: options.body.get("script_link"),
              remarks: options.body.get("remarks"),
              approach_date: options.body.get("approach_date"),
              approached_via: options.body.get("approached_via"),
              quote: JSON.parse(String(options.body.get("quote") || "{}")),
              communication_files: [...options.body.getAll("communication_files")].map((file, index) => ({
                id: `communication-${index + 1}`,
                path: `creator-approach-communication/communication-${index + 1}-${file.name}`,
                file_name: file.name,
                content_type: file.type || "application/octet-stream",
                size: file.size
              }))
            }
          : JSON.parse(options.body);
        return { ok: true, text: async () => JSON.stringify({ success: true, data: {
          approach_concept_idea: body.concept_idea,
          approach_concept_link: body.concept_link,
          approach_script_link: body.script_link,
          approach_remarks: body.remarks,
          approach_date: body.approach_date,
          approached_via: body.approached_via === "whatsapp" ? "Whatsapp" : body.approached_via,
          approach_saved_at: "2026-10-28T12:00:00.000Z",
          approach_completed: true,
          first_quote: body.quote,
          quotation: body.quote.quotation,
          approach_communication_files: body.communication_files
        } }) };
      }
      if (options?.method === "PATCH" && url.endsWith("/negotiation")) {
        const body = JSON.parse(options.body);
        const saved = {
          negotiated_rate: body.negotiated_rate,
          negotiation_decision: body.negotiation_decision,
          negotiation_next_action: body.negotiation_next_action,
          negotiation_rounds: body.negotiation_rounds,
          accepted_quotation_number: body.accepted_quotation_number,
          accepted_quotation_price: body.accepted_quotation_price,
          negotiation_completed: body.negotiation_completed,
          negotiation_saved_at: "2026-10-28T13:00:00.000Z",
          payment_available: body.payment_available
        };
        stored.forEach(creator => Object.assign(creator, saved));
        return { ok: true, text: async () => JSON.stringify({ success: true, data: saved }) };
      }
      if (options?.method === "PATCH" && url.endsWith("/negotiation/founder-confirmation")) {
        const creator = stored.find(item => url.includes(item.id));
        const saved = {
          negotiation_decision: "founder_confirmed",
          negotiation_next_action: "execution",
          negotiation_completed: true,
          negotiation_saved_at: "2026-10-28T14:00:00.000Z",
          payment_available: false
        };
        if (creator) Object.assign(creator, saved);
        return { ok: true, text: async () => JSON.stringify({ success: true, data: saved }) };
      }
      if (options?.method === "PATCH" && url.endsWith("/quotation-status")) {
        const creator = stored.find(item => url.includes(item.id));
        const body = JSON.parse(options.body);
        const saved = { quotation_status: body.quotation_status, quotation_status_updated_at: "2026-10-30T12:00:00.000Z" };
        if (creator) Object.assign(creator, saved);
        return { ok: true, text: async () => JSON.stringify({ success: true, data: saved }) };
      }
      if (options?.method === "PATCH" && url.endsWith("/execution")) {
        const saved = {
          execution_saved_at: "2026-10-29T15:00:00.000Z",
          execution_contract_path: "creator-execution-contracts/11111111-1111-4111-8111-111111111111-signed-contract.pdf",
          execution_contract_file_name: "signed-contract.pdf",
          execution_products: [{ component_name: "Sample Product", quantity: 3 }],
          ...executionSaveResults.shift()
        };
        const creator = stored.find(item => url.includes(item.id));
        if (creator) Object.assign(creator, saved);
        return { ok: true, text: async () => JSON.stringify({ success: true, data: saved }) };
      }
      if (options?.method === "PATCH" && url.endsWith("/payment")) {
        const creator = stored.find(item => url.includes(item.id));
        const entries = JSON.parse(options.body.get("ad_rights_entries") || "[]");
        const metadata = entries.map(entry => {
          const previous = creator?.payment_ad_rights_invoices?.find(item => item.entry_id === entry.entry_id);
          const file = options.body.get(`ad_rights_invoice_${entry.entry_id}`);
          return { entry_id: entry.entry_id, rate: entry.rate, months: entry.months,
            invoice_path: file ? `ad-rights/${entry.entry_id}/${file.name}` : previous?.invoice_path ?? null,
            file_name: file?.name || previous?.file_name || null,
            content_type: file?.type || previous?.content_type || null };
        });
        const saved = {
          id: creator.id,
          execution_contract_path: "creator-execution-contracts/11111111-1111-4111-8111-111111111111-signed-contract.pdf",
          payment_contract_date: "2026-10-29",
          payment_terms: options.body.get("payment_terms"),
          payment_unpaid_date: "2026-11-01",
          payment_invoice_path: "creator-payment-invoices/invoice.pdf",
          payment_ad_rights: entries.length ? entries.map(entry => `${entry.rate}*${entry.months}=${Number(entry.rate) * Number(entry.months)}`).join(";") : null,
          payment_ad_rights_invoices: metadata,
          ...paymentSaveResults.shift()
        };
        if (creator) Object.assign(creator, saved);
        return { ok: true, text: async () => JSON.stringify({ success: true, data: saved }) };
      }
      if (url.includes("/followups")) {
        const offset = Number(new URL(`http://localhost${url}`).searchParams.get("offset") || 0);
        const page = followupPages?.[offset];
        if (page) return { ok: true, text: async () => JSON.stringify({ success: true, ...page }) };
        return { ok: true, text: async () => JSON.stringify({ success: true, data: followups, total: followups.length, hasMore: false }) };
      }
      return { ok: true, text: async () => JSON.stringify({ success: true, data: stored, total: stored.length, hasMore: false }) };
    }
    throw new Error(`Unexpected request: ${url}`);
  };
  for (const dialog of [...window.document.querySelectorAll("dialog")].filter(Boolean)) {
    dialog.showModal = () => { dialog.open = true; };
    dialog.close = () => { dialog.open = false; };
  }
  const scripts = [...window.document.querySelectorAll("script:not([src])")];
  window.eval(fs.readFileSync(path.join(__dirname, "../../frontend/js/premium-ux.js"), "utf8"));
  for (const script of scripts) window.eval(script.textContent);
  window.document.dispatchEvent(new window.Event("DOMContentLoaded"));
  await new Promise(resolve => setImmediate(resolve));
  const directoryTab = window.document.getElementById("creatorDirectoryTab");
  if (creatorListInitiallyOpen && directoryTab.getAttribute("aria-expanded") !== "true") {
    directoryTab.click();
    await new Promise(resolve => setImmediate(resolve));
    await new Promise(resolve => setImmediate(resolve));
  } else if (!creatorListInitiallyOpen && directoryTab.getAttribute("aria-expanded") === "true") {
    directoryTab.click();
    await new Promise(resolve => setImmediate(resolve));
  }
  return { window, calls, close: () => window.close() };
}

test("Creator List opens by default on the direct creator workspace URL and remains toggleable", async () => {
  const { window, close } = await openPage({ creatorListInitiallyOpen: true });
  try {
    const doc = window.document;
    const tab = doc.getElementById("creatorDirectoryTab");
    const panel = doc.getElementById("creatorListPanel");
    assert.equal(tab.getAttribute("aria-expanded"), "true");
    assert.equal(panel.hidden, false);
    tab.click();
    assert.equal(tab.getAttribute("aria-expanded"), "false");
    assert.equal(panel.hidden, true);
    tab.click();
    assert.equal(tab.getAttribute("aria-expanded"), "true");
    assert.equal(panel.hidden, false);
  } finally { close(); }
});

test("Creator List searches the complete profile directory by creator name", async () => {
  const profiles = Array.from({ length: 20 }, (_, index) => ({
    id: `profile-${index}`,
    name: index === 19 ? "Shwetha Rao" : `Creator ${index}`,
    instagram_username: index === 19 ? "shwetharao" : `creator_${index}`,
    creator_team: "SOCIAL"
  }));
  const { window, close } = await openPage({ creatorListInitiallyOpen: true, splitProfiles: profiles });
  try {
    const doc = window.document;
    const search = doc.getElementById("creatorProfilesSearch");
    search.value = "Shwetha";
    search.dispatchEvent(new window.Event("input", { bubbles: true }));
    for (let attempt = 0; attempt < 30 && !doc.getElementById("creatorProfilesListBody").textContent.includes("Shwetha Rao"); attempt++) {
      await new Promise(resolve => setImmediate(resolve));
    }
    assert.match(doc.getElementById("creatorProfilesListBody").textContent, /Shwetha Rao/);
    assert.match(doc.getElementById("creatorProfilesListStatus").textContent, /1-1 of 1 creators/);
  } finally { close(); }
});

test("work history cards use each work's execution date", async () => {
  const profile = {
    id: "profile-anubhav",
    name: "Anubhav",
    instagram_username: "anubhavnandaofficial",
    relationship_status: "previously_worked",
    _worksLoaded: true,
    works: [
      {
        id: "work-july",
        title: "Anubhav - 04 Nov 2026",
        created_at: "2026-11-04T12:00:00.000Z",
        work_status: "not_started",
        work_data: { execution_date: "2026-07-12" }
      },
      {
        id: "work-may",
        title: "Anubhav - 04 Nov 2026",
        created_at: "2026-11-04T12:00:00.000Z",
        work_status: "not_started",
        work_data: { execution_date: "2026-05-20" }
      }
    ]
  };
  const { window, close } = await openPage({ splitProfiles: [profile] });
  try {
    const doc = window.document;
    doc.getElementById("createWorkTabBtn").click();
    for (let attempt = 0; attempt < 30 && !doc.querySelector(".creator-profile-history-link"); attempt++) {
      await new Promise(resolve => setTimeout(resolve, 10));
    }
    doc.querySelector(".creator-profile-history-link").click();
    await new Promise(resolve => setImmediate(resolve));
    const cards = [...doc.querySelectorAll(".creator-work-history-card")];
    assert.equal(cards.length, 2);
    assert.match(cards[0].querySelector("h3").textContent, /Anubhav - 12 Jul 2026/);
    assert.match(cards[0].querySelector(".creator-work-history-card__date").textContent, /Execution 12 Jul 2026/);
    assert.match(cards[1].querySelector("h3").textContent, /Anubhav - 20 May 2026/);
    assert.match(cards[1].querySelector(".creator-work-history-card__date").textContent, /Execution 20 May 2026/);
  } finally { close(); }
});

test("Creator List workflow filters include creators who completed a later stage", async () => {
  const { window, calls, close } = await openPage({ initialCreators: [
    { id: "approach-only", name: "Approach only", instagram_username: "approach_only", approach_completed: true },
    { id: "negotiation-only", name: "Negotiation only", instagram_username: "negotiation_only", approach_completed: true, negotiation_completed: true },
    { id: "execution-only", name: "Execution only", instagram_username: "execution_only", approach_completed: true, negotiation_completed: true, execution_saved_at: "2026-10-30T12:00:00.000Z" },
    { id: "payment-only", name: "Payment only", instagram_username: "payment_only", approach_completed: true, negotiation_completed: true, execution_saved_at: "2026-10-30T12:00:00.000Z", execution_contract_path: "contracts/payment.pdf", payment_invoice_path: "invoices/payment.pdf" },
    { id: "not-started", name: "Not started", instagram_username: "not_started" }
  ] });
  try {
    const doc = window.document;
    const namesFor = async value => {
      const filter = doc.getElementById("creatorWorkflowFilter");
      filter.value = value;
      filter.dispatchEvent(new window.Event("change", { bubbles: true }));
      await new Promise(resolve => setImmediate(resolve));
      return [...doc.querySelectorAll("#creatorListSummaryBody tr")].map(row => row.querySelector(".creator-list-summary-name").textContent.trim());
    };
    assert.deepEqual(new Set(await namesFor("approach")), new Set(["Approach only", "Negotiation only", "Execution only", "Payment only"]));
    assert.deepEqual(new Set(await namesFor("negotiation")), new Set(["Negotiation only", "Execution only", "Payment only"]));
    assert.deepEqual(new Set(await namesFor("execution")), new Set(["Execution only", "Payment only"]));
    assert.deepEqual(await namesFor("payment"), ["Payment only"]);
  } finally { close(); }
});

test("Creator List exports the filtered creator profiles as escaped CSV", async () => {
  const { window, close } = await openPage({ creatorListInitiallyOpen: true, initialCreators: [
    {
      id: "csv-match", name: 'Aanya, "Prime"', instagram_username: "aanya_prime", instagram_profile_url: "https://instagram.com/aanya_prime",
      contact_number: "+91 98765 43210", email: "aanya@example.com", city: "Bengaluru", content_categories: ["Food", "Family & Parenting"],
      content_language: "English", previously_worked: true, assigned_team_member_name: "Sam", creator_team: "MARKETING",
      followers_count: "1500", audience_location: "India\nSouth", approach_completed: true
    },
    { id: "csv-match-repeat", name: 'Aanya, "Prime"', instagram_username: "aanya_prime", email: "updated@example.com", audience_location: "India\nSouth", creator_team: "MARKETING", created_at: "2026-11-04T10:00:00Z" },
    { id: "csv-hidden", name: "Hidden creator", instagram_username: "hidden_creator", creator_team: "SOCIAL", approach_completed: true, negotiation_completed: true }
  ] });
  try {
    const doc = window.document;
    let downloaded = null;
    window.URL.createObjectURL = blob => { downloaded = blob; return "blob:creator-export"; };
    window.URL.revokeObjectURL = () => {};
    const filter = doc.getElementById("creatorTeamFilter");
    filter.value = "marketing";
    filter.dispatchEvent(new window.Event("change", { bubbles: true }));
    await new Promise(resolve => setImmediate(resolve));
    const button = doc.getElementById("exportCreatorsCsvBtn");
    assert.equal(button.disabled, false);
    button.click();
    assert.ok(downloaded instanceof window.Blob);
    const csv = await downloaded.text();
    assert.match(csv, /Name,Instagram Username/);
    assert.match(csv, /"Aanya, ""Prime""",@aanya_prime/);
    assert.match(csv, /updated@example\.com/);
    assert.equal((csv.match(/@aanya_prime/g) || []).length, 1);
    assert.match(csv, /"India\nSouth"/);
    assert.doesNotMatch(csv, /Hidden creator/);
  } finally { close(); }
});

function fillRequiredCreatorFields(doc, username = "jules") {
  doc.getElementById("assignedTeamMemberId").value = "self";
  doc.getElementById("instagramUsername").value = username;
  doc.getElementById("contactNumber").value = "+91 98765 43210";
  doc.getElementById("email").value = "creator@example.com";
  doc.getElementById("contentCategories").value = "Lifestyle";
  doc.getElementById("contentLanguage").value = "English";
  doc.getElementById("contentLanguage").dispatchEvent(new doc.defaultView.Event("change", { bubbles: true }));
}

function attachPaymentAdRightsInvoice(window, row, name = "ad-rights-invoice.bin") {
  const input = row.querySelector("[data-ad-rights-invoice]");
  const file = new window.File(["invoice"], name, { type: "application/octet-stream" });
  Object.defineProperty(input, "files", { configurable: true, value: [file] });
  input.dispatchEvent(new window.Event("change", { bubbles: true }));
  return file;
}

function savedExecutionCreator(overrides = {}) {
  return {
    id: "00000000-0000-4000-8000-000000000002",
    name: "Aanya", instagram_username: "aanya", followers_count: "1500",
    approach_completed: true, quotation: "3000.00", video_total: "2500.00", ad_rights_total: "500.00",
    first_quote: { videos: [{ video_cost: "2500.00" }], ad_rights: [{ months: "2", amount: "250.00" }] },
    negotiation_completed: true, negotiation_decision: "founder_confirmed", negotiation_next_action: "execution",
    accepted_quotation_price: "1000.00", founder_confirmed_at: "2026-10-29T14:00:00.000Z",
    execution_saved_at: "2026-10-29T15:00:00.000Z",
    execution_contract_path: "creator-execution-contracts/signed-contract.pdf", execution_contract_file_name: "signed-contract.pdf",
    execution_products: [{ component_name: "Sample Product", quantity: 3 }],
    execution_tracking_link: "https://tracking.example.com/order/123", execution_dispatch_date: "2026-10-29",
    execution_date: "2026-11-01", execution_product_cost: "50.00", execution_delivery_cost: "25.00",
    execution_advance: "100.00", execution_remaining: "900.00", execution_total_cost: "1075.00",
    payment_contract_date: "2026-10-29", payment_unpaid_date: "2026-11-01", payment_invoice_path: "creator-payment-invoices/invoice.pdf",
    ...overrides
  };
}

test("creator page exposes the agreed profile and initial follow-up fields in an Add Creator dialog", async () => {
    assert.match(serverSource, /app\.get\("\/influencer-followup\.html",\s*requirePageAuth,\s*requirePagePermission\("instagramCreatorPageAccess"\)/);
    assert.match(serverSource, /function hasInstagramCreatorPageAccess\(user\)/);
    assert.ok(serverSource.indexOf('app.get("/api/influencers/history"') < serverSource.indexOf('app.get("/api/influencers/:id"'), "history route must be registered before the single-creator route");
  const { window, close } = await openPage();
  try {
    const doc = window.document;
    assert.match(doc.head.innerHTML, /session-guard\.js/);
    assert.equal(doc.querySelector('.app-nav__influencer-tab[aria-current="page"]') !== null, true);
    assert.equal(doc.getElementById("creatorDirectoryTab").textContent, "Creator List");
    assert.equal(doc.getElementById("heroAddCreatorBtn").textContent, "Creator List");
    assert.equal(doc.querySelector('[data-team-dashboard-tab="marketing"]').textContent, "Performance Team Dashboard");
    assert.equal(doc.querySelector('#creatorTeamFilter option[value="marketing"]').textContent, "Performance");
    assert.equal(doc.querySelector('[data-creator-team="marketing"]').textContent, "Performance");
    doc.getElementById("heroAddCreatorBtn").click();
    await new Promise(resolve => setImmediate(resolve));
    doc.getElementById("addCreatorBtn").click();
    assert.equal(doc.getElementById("creatorDialog").hidden, false);
    for (const id of [
      "name", "instagramProfileUrl", "contactNumber", "email", "city",
      "contentCategories", "contentLanguage", "previouslyWorked", "assignedTeamMemberId",
      "followersCount", "highestReelViews", "audienceLocation",
      "topicDiscussed", "quotedPrice", "discussionNotes", "contactedAt", "nextFollowupAt", "followupStatus"
    ]) assert.ok(doc.getElementById(id), `Missing ${id}`);
    assert.ok(doc.getElementById("instagramUsername"));
    assert.ok(doc.querySelector('[data-creator-team="social"]'));
    assert.ok(doc.querySelector('[data-creator-team="marketing"]'));
    assert.equal(doc.getElementById("highestReelViews").closest(".creator-field").hidden, true);
    assert.equal(doc.getElementById("audienceLocation").closest(".creator-field").hidden, true);
    assert.equal(doc.getElementById("creatorFollowupSection").hidden, true);
    assert.ok(doc.getElementById("saveCreatorBtn"));
    assert.match(doc.body.textContent, /save/i);
    assert.match(doc.body.textContent, /Instagram Metrics/);
    const categories = doc.getElementById("contentCategories");
    assert.ok(categories.querySelector('option[value="custom"]'));
    categories.value = "custom";
    categories.dispatchEvent(new window.Event("change", { bubbles: true }));
    assert.equal(doc.getElementById("customContentCategory").hidden, false);
    assert.equal(doc.getElementById("customContentCategory").required, true);
  } finally { close(); }
});

test("Add Creator detects a prior campaign and loads its profile into a new campaign form", async () => {
  const { window, calls, close } = await openPage({ initialCreators: [{
    id: "00000000-0000-4000-8000-000000000002",
    name: "Aanya Kapoor",
    instagram_username: "aanya_style",
    instagram_profile_url: "https://www.instagram.com/aanya_style/",
    contact_number: "+91 98765 43210",
    email: "aanya@example.com",
    content_categories: ["Lifestyle"],
    content_language: "English",
    previously_worked: true,
    followers_count: "1500"
  }] });
  try {
    const doc = window.document;
    doc.getElementById("addCreatorBtn").click();
    doc.getElementById("instagramProfileUrl").value = "https://www.instagram.com/aanya_style/";
    doc.getElementById("instagramProfileUrl").dispatchEvent(new window.Event("input", { bubbles: true }));
    await new Promise(resolve => setTimeout(resolve, 550));
    assert.equal(doc.getElementById("creatorDialogTitle").textContent, "Add Creator");
    assert.equal(doc.getElementById("creatorPreview").hidden, true);
    assert.equal(doc.getElementById("name").value, "");
    assert.equal(doc.getElementById("email").value, "");
    assert.equal(doc.getElementById("previouslyWorked").value, "");
    assert.equal(doc.getElementById("creatorExistingMatch").hidden, true);
    assert.equal(doc.getElementById("loadExistingCreatorBtn").hidden, true);
    assert.equal(calls.some(call => call.url.startsWith("/api/influencers/lookup")), false);
  } finally { close(); }
});

test("Creator List name history button opens the repeat-campaign popup", async () => {
  const { window, calls, close } = await openPage({
    creatorListInitiallyOpen: true,
    initialCreators: [
      { id: "campaign-2", name: "Aanya", instagram_username: "aanya_style", created_at: "2026-11-01T10:00:00.000Z", payment_invoice_path: "invoice.pdf", first_quote: { videos: [{ video_cost: "1000" }] }, quotation: "1500.00", video_total: "1000.00", negotiated_rate: "900.00", accepted_quotation_price: "900.00", execution_date: "2026-10-28", ad_rights_total: "250.00", payment_ad_rights: "400*15=6000;500*3=1500;100*100=10000" },
      { id: "campaign-1", name: "Aanya", instagram_username: "aanya_style", created_at: "2026-10-01T10:00:00.000Z", previously_worked: false, quotation: "800.00", video_total: "800.00", negotiated_rate: "700.00", execution_date: "2026-09-20", ad_rights_total: "150.00" }
    ]
  });
  try {
    const doc = window.document;
    const historyButton = doc.querySelector("#creatorListSummaryBody .creator-history-toggle");
    assert.ok(historyButton);
    historyButton.click();
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(doc.getElementById("creatorHistoryDialog").open, true);
    assert.match(doc.getElementById("creatorHistoryDialogBody").textContent, /Prior campaign records/);
    assert.match(doc.getElementById("creatorHistoryDialogBody").textContent, /Paid videos/);
    assert.match(doc.getElementById("creatorHistoryDialogBody").textContent, /Original quotation/);
    assert.match(doc.getElementById("creatorHistoryDialogBody").textContent, /₹1,500/);
    assert.match(doc.getElementById("creatorHistoryDialogBody").textContent, /₹900/);
    assert.match(doc.getElementById("creatorHistoryDialogBody").textContent, /28 Oct 2026/);
    assert.match(doc.getElementById("creatorHistoryDialogBody").textContent, /400\*15=6000;\s+500\*3=1500;\s+100\*100=10000/);
    assert.ok(calls.some(call => call.url.startsWith("/api/influencers/history")));
  } finally { close(); }
});

test("repeat campaigns keep Accept and Reject visible until explicitly accepted", async () => {
  const { window, calls, close } = await openPage({
    creatorListInitiallyOpen: true,
    initialCreators: [{ id: "repeat-campaign", name: "Aanya", instagram_username: "aanya_style", previously_worked: true, approach_completed: true }]
  });
  try {
    const decisionCell = window.document.querySelector("#creatorListSummaryBody tr .creator-decision-status-cell");
    assert.match(decisionCell.textContent, /Accept/);
    assert.match(decisionCell.textContent, /Reject/);
    assert.equal(decisionCell.querySelectorAll(".creator-table-action.accept, .creator-table-action.decline").length, 2);
  } finally { close(); }
});

test("staff without Instagram Creator Access see creators but no save actions", async () => {
  const { window, calls, close } = await openPage({
    canSaveCreators: false,
    initialCreators: [{ id: "00000000-0000-4000-8000-000000000002", name: "Aanya", instagram_username: "aanya", followers_count: "1500" }]
  });
  try {
    const doc = window.document;
    assert.match(doc.getElementById("creatorList").textContent, /Aanya/);
    assert.equal(doc.getElementById("addCreatorBtn").hidden, true);
    assert.equal(doc.getElementById("heroAddCreatorBtn").disabled, false);
    assert.equal(doc.querySelector('[data-action="add-followup"]'), null);
    assert.equal(doc.getElementById("creatorReadOnlyNotice").hidden, false);
    doc.getElementById("saveCreatorBtn").click();
    doc.getElementById("saveFollowupBtn").click();
    assert.equal(calls.filter(call => call.options?.method === "POST").length, 0);
  } finally { close(); }
});

test("Creator View Access shows creator data while hiding edit controls", async () => {
  const { window, close } = await openPage({
    canSaveCreators: false,
    creatorViewAccess: true,
    creatorEditAccess: false,
    initialCreators: [{ id: "view-only", name: "Aanya", instagram_username: "aanya", followers_count: "1500" }]
  });
  try {
    const doc = window.document;
    assert.equal(doc.getElementById("creatorReadOnlyNotice").hidden, false);
    assert.equal(doc.getElementById("addCreatorBtn").hidden, true);
    assert.equal(doc.querySelectorAll("#creatorList .creator-table-action").length, 0);
    assert.match(doc.querySelector("#creatorListSummaryBody").textContent, /@aanya/);
  } finally { close(); }
});

test("granular Creator workflow access locks only the assigned stages", async () => {
  const { window, close } = await openPage({
    creatorViewAccess: true,
    creatorEditAccess: true,
    creatorDecisionAccess: false,
    creatorApproachAccess: true,
    creatorNegotiationAccess: false,
    creatorExecutionAccess: true,
    creatorPaymentAccess: false,
    creatorListInitiallyOpen: true,
    initialCreators: [{ id: "granular-access", name: "Aanya", instagram_username: "aanya", followers_count: "1500" }]
  });
  try {
    const doc = window.document;
    const row = doc.querySelector("#creatorListSummaryBody tr");
    assert.equal(row.querySelector(".creator-decision-status-cell .creator-decision-status-cell button"), null);
    assert.match(row.querySelector(".creator-decision-status-cell").textContent, /Decision locked/);
    const stages = [...row.querySelectorAll(".creator-workflow-status")];
    assert.equal(stages.every(stage => stage.querySelector("svg[aria-hidden='true']")), true);
    assert.equal(stages[0].getAttribute("aria-label"), "Approach not completed");
    assert.equal(stages[0].disabled, false, "Approach is independently controlled by Approach Access");
    assert.equal(stages[1].disabled, true, "Negotiation access is denied");
    assert.equal(stages[2].disabled, true, "Execution waits for the earlier stages");
    assert.equal(stages[3].disabled, true, "Payment access is denied");
  } finally { close(); }
});

test("Creator Information searches saved creators by name and Instagram username", async () => {
  const { window, close } = await openPage({
    initialCreators: [
      { id: "00000000-0000-4000-8000-000000000002", name: "Aanya Kapoor", instagram_username: "aanya_style", followers_count: "1500" },
      { id: "00000000-0000-4000-8000-000000000003", name: "Rohit Sharma", instagram_username: "rohit_creates", followers_count: "2200" }
    ]
  });
  try {
    const doc = window.document;
    const search = doc.getElementById("creatorSearch");
    search.value = "ROHIT_CREATES";
    doc.getElementById("creatorSearchForm").requestSubmit();
    await new Promise(resolve => setTimeout(resolve, 260));
    const cards = [...doc.querySelectorAll(".creator-card")];
    assert.equal(cards.length, 2);
    assert.equal(cards[0].hidden, true);
    assert.equal(cards[1].hidden, false);
    assert.equal(doc.getElementById("creatorCount").textContent, "1 matching creator");
  } finally { close(); }
});

test("Creator search submits partial names, handles and profile links across pages and counts unique creators", async () => {
  const first = { id: "abhra-1", name: "Abhra", instagram_username: "abhra_one", creator_team: "SOCIAL" };
  const second = { id: "abhra-2", name: "Abhra", instagram_username: "abhra_two", creator_team: "MARKETING" };
  const repeat = { ...first, id: "abhra-repeat", name: "Abhra latest", instagram_username: "ABHRA_ONE", created_at: "2026-11-04T10:00:00Z" };
  const unrelated = { id: "other", name: "Rohit", instagram_username: "rohit" };
  const { window, calls, close } = await openPage({ creatorListInitiallyOpen: true, creatorPages: {
    0: { data: [first, unrelated], total: 4, hasMore: true },
    2: { data: [second, repeat], total: 4, hasMore: false }
  } });
  try {
    const doc = window.document;
    const input = doc.getElementById("creatorSearch");
    const form = doc.getElementById("creatorSearchForm");
    const names = () => [...doc.querySelectorAll("#creatorListSummaryBody .creator-list-summary-name")].map(node => node.textContent).sort();
    const settle = async () => { for (let i = 0; i < 8; i++) await new Promise(resolve => setImmediate(resolve)); };
    assert.ok(doc.getElementById("creatorListPanel").contains(form));
    input.value = "ab";
    input.dispatchEvent(new window.Event("input", { bubbles: true }));
    assert.deepEqual(names(), ["Abhra", "Abhra latest", "Rohit"], "Typing alone does not apply the query");
    for (const query of ["ab", "ABH", " abhr "]) {
      input.value = query;
      form.querySelector("button").click();
      await settle();
      assert.deepEqual(names(), ["Abhra", "Abhra latest"]);
      assert.equal(doc.getElementById("creatorListSummaryCount").textContent, "2 matching creators");
      assert.equal(doc.getElementById("creatorListSummaryMore").hidden, true);
    }
    assert.ok(calls.some(call => call.url.includes("offset=2")), "Fetches matching creators beyond the first page");
    const team = doc.getElementById("creatorTeamFilter");
    team.value = "marketing";
    team.dispatchEvent(new window.Event("change", { bubbles: true }));
    await new Promise(resolve => setTimeout(resolve, 260));
    await settle();
    assert.equal(doc.getElementById("creatorListSummaryCount").textContent, "1 matching creator");
    team.value = "all";
    team.dispatchEvent(new window.Event("change", { bubbles: true }));
    for (const query of ["@ABHRA_TWO", "https://www.instagram.com/abhra_two/?igsh=example", "instagram.com/abhra_two/"]) {
      input.value = query;
      form.requestSubmit();
      await settle();
      assert.deepEqual(names(), ["Abhra"]);
      assert.equal(doc.getElementById("creatorListSummaryCount").textContent, "1 matching creator");
    }
    input.value = "missing-name";
    form.requestSubmit();
    await settle();
    assert.deepEqual(names(), []);
    assert.equal(doc.getElementById("creatorListSummaryEmpty").hidden, false);
    input.value = "";
    input.dispatchEvent(new window.Event("input", { bubbles: true }));
    await settle();
    assert.deepEqual(names(), ["Abhra", "Abhra latest", "Rohit"]);
    assert.equal(doc.getElementById("creatorListSummaryMore").hidden, true);
  } finally { close(); }
});

test("Creator List always loads creators from both teams", async () => {
  const { window, calls, close } = await openPage({ initialCreators: [
    { id: "00000000-0000-4000-8000-000000000002", name: "Social creator", instagram_username: "social_creator", followers_count: "1500", creator_team: "SOCIAL" },
    { id: "00000000-0000-4000-8000-000000000003", name: "Performance creator", instagram_username: "marketing_creator", followers_count: "1800", creator_team: "MARKETING" }
  ] });
  try {
    const doc = window.document;
    doc.getElementById("creatorDirectoryTab").click();
    await new Promise(resolve => setImmediate(resolve));
    await new Promise(resolve => setImmediate(resolve));
    assert.match(doc.getElementById("creatorListSummaryBody").textContent, /Social creator/);
    assert.match(doc.getElementById("creatorListSummaryBody").textContent, /Performance creator/);
    const allCreatorsCall = calls.find(call => call.url.includes("/api/influencers?") && call.url.includes("team=all"));
    assert.ok(allCreatorsCall);
    assert.match(allCreatorsCall.url, /limit=10/);
  } finally { close(); }
});

test("Creator List previews only the selected creator's forms in workflow order", async () => {
  const creator = {
    id: "00000000-0000-4000-8000-000000000002", name: "Aanya <script>alert(1)</script>", instagram_username: "aanya",
    contact_number: "+91 98765 43210", email: "aanya@example.com", creator_team: "SOCIAL", approach_completed: true,
    approach_concept_idea: "Summer launch", approach_concept_link: "https://example.com/concept", approach_script_link: "https://example.com/script",
    approach_date: "2026-10-01", approached_via: "Email", approach_remarks: "Approved", approach_saved_at: "2026-10-01T10:00:00Z",
    first_quote: { videos: [{ video_cost: "1000", ad_rights_months: "2", ad_rights_amount: "50" }, { video_cost: "2000" }], ad_rights: [{ months: "3", amount: "100" }] },
    quotation: "3450", video_total: "3000", ad_rights_total: "450", negotiation_completed: true, negotiation_decision: "founder_confirmed",
    negotiation_saved_at: "2026-10-02T10:00:00Z", negotiated_rate: "3000", accepted_quotation_number: 2, accepted_quotation_price: "3000",
    negotiation_rounds: [{ quotation_number: 1, quoted_price: "3200", decision: "counter", next_action: "revise", saved_at: "2026-10-02T09:00:00Z" }],
    execution_saved_at: "2026-10-03T10:00:00Z", execution_product_reached_date: "2026-10-04", execution_link: "https://example.com/ad",
    execution_delivery_cost: "100", execution_products: [{ component_name: "Sample Product", quantity: 2 }], execution_contract_file_name: "signed.pdf",
    execution_advance: "1000", execution_remaining: "2000", payment_contract_date: "2026-10-05", payment_terms: "10% Advance Given",
    payment_unpaid_date: "2026-10-20", payment_invoice_file_name: "invoice.pdf", payment_invoice_path: "invoices/invoice.pdf",
    execution_contract_path: "contracts/signed.pdf", payment_ad_rights: "100*12=1200"
  };
  const otherCreator = { id: "00000000-0000-4000-8000-000000000003", name: "Other creator", instagram_username: "other" };
  const { window, close } = await openPage({ initialCreators: [creator, otherCreator], followups: [{ topic_discussed: "Launch", contacted_at: "2026-10-01", next_followup_at: "2026-10-02", status: "completed", quoted_price: "3000", notes: "Ready" }] });
  const printDom = new JSDOM("<!doctype html><html><body></body></html>", { url: "http://localhost:5000/creator-forms.html" });
  let printed = false;
  const printWindow = printDom.window;
  printWindow.focus = () => {};
  printWindow.print = () => { printed = true; };
  window.open = () => printWindow;
  try {
    const doc = window.document;
    doc.getElementById("creatorDirectoryTab").click();
    await new Promise(resolve => setImmediate(resolve));
    const row = [...doc.querySelectorAll("#creatorListSummaryBody tr")].find(item => item.textContent.includes("Aanya"));
    assert.ok(row);
    row.lastElementChild.querySelector(".creator-table-action:last-child").click();
    await new Promise(resolve => setTimeout(resolve, 150));
    const report = printDom.window.document;
    const text = report.body.textContent;
    assert.match(text, /Summer launch/);
    assert.match(text, /Video 2/);
    assert.match(text, /AD Rights 1/);
    assert.match(text, /Sample Product/);
    assert.match(text, /signed\.pdf/);
    assert.match(text, /invoice\.pdf/);
    assert.match(text, /Launch/);
    assert.doesNotMatch(text, /Other creator/);
    assert.equal(report.querySelectorAll("script").length, 0);
    assert.equal(report.querySelector("[data-print-action=print]").textContent, "Print / Save as PDF");
    assert.match(report.querySelector("style").textContent, /@media print/);
    const sectionOrder = ["Creator Information", "Approach", "Negotiation", "Execution", "Payment", "Follow-up History"].map(title => text.indexOf(title));
    assert.deepEqual(sectionOrder, [...sectionOrder].sort((a, b) => a - b));
    report.querySelector("[data-print-action=print]").click();
    assert.equal(printed, true);
  } finally { close(); printDom.window.close(); }
});

test("Creator Forms preview keeps incomplete workflow sections and follows all follow-up pages", async () => {
  const creator = { id: "00000000-0000-4000-8000-000000000002", name: "Incomplete creator", instagram_username: "incomplete" };
  const { window, close } = await openPage({ initialCreators: [creator], followupPages: {
    0: { data: [{ topic_discussed: "First page" }], total: 2, hasMore: true },
    1: { data: [{ topic_discussed: "Second page" }], total: 2, hasMore: false }
  } });
  const printDom = new JSDOM("<!doctype html><html><body></body></html>");
  const printWindow = printDom.window;
  printWindow.focus = () => {};
  printWindow.print = () => {};
  window.open = () => printWindow;
  try {
    const doc = window.document;
    doc.getElementById("creatorDirectoryTab").click();
    await new Promise(resolve => setImmediate(resolve));
    doc.querySelector("#creatorListSummaryBody tr").lastElementChild.querySelector(".creator-table-action:last-child").click();
    await new Promise(resolve => setTimeout(resolve, 150));
    const text = printDom.window.document.body.textContent;
    assert.equal((text.match(/Not completed/g) || []).length, 4);
    assert.match(text, /First page/);
    assert.match(text, /Second page/);
  } finally { close(); printDom.window.close(); }
});

test("Creator decision status does not gate Approach and rejected creators remain marked", async () => {
  const { window, calls, close } = await openPage({ initialCreators: [
    { id: "00000000-0000-4000-8000-000000000002", name: "Pending creator", instagram_username: "pending_creator", followers_count: "1500" },
    { id: "00000000-0000-4000-8000-000000000003", name: "Already accepted", instagram_username: "already_accepted", followers_count: "1800", quotation_status: "accepted" },
    { id: "00000000-0000-4000-8000-000000000004", name: "Already rejected", instagram_username: "already_rejected", followers_count: "1700", quotation_status: "declined" }
  ] });
  try {
    const doc = window.document;
    doc.getElementById("creatorDirectoryTab").click();
    await new Promise(resolve => setImmediate(resolve));
    const pendingRow = [...doc.querySelectorAll("#creatorListSummaryBody tr")].find(row => row.textContent.includes("Pending creator"));
    const acceptedRow = [...doc.querySelectorAll("#creatorListSummaryBody tr")].find(row => row.textContent.includes("Already accepted"));
    assert.ok(pendingRow);
    assert.ok(acceptedRow);
    const rows = [...doc.querySelectorAll("#creatorListSummaryBody tr")];
    assert.equal(rows.at(-1).textContent.includes("Already rejected"), true);
    assert.equal(rows.at(-1).classList.contains("creator-list-row--rejected"), true);
    assert.equal(rows.at(-1).querySelector(".creator-decision-status-cell").textContent.trim(), "Rejected");
    assert.deepEqual([...pendingRow.querySelectorAll(".creator-decision-status-cell .creator-table-action")].map(button => button.textContent), ["Accept", "Reject"]);
    assert.equal(pendingRow.querySelector(".creator-workflow-status").disabled, false);
    assert.notEqual(pendingRow.querySelector(".creator-workflow-status").title, "Accept this creator in Decision Status before opening Approach");
    assert.equal(acceptedRow.querySelector(".creator-workflow-status").disabled, false);

    pendingRow.querySelector(".creator-table-action.accept").click();
    await new Promise(resolve => setImmediate(resolve));
    assert.ok(calls.some(call => call.url.endsWith("/quotation-status") && call.options?.method === "PATCH"));
    const acceptedPendingRow = [...doc.querySelectorAll("#creatorListSummaryBody tr")].find(row => row.textContent.includes("Pending creator"));
    assert.match(acceptedPendingRow.textContent, /Accepted/);
    assert.equal(acceptedPendingRow.querySelector(".creator-workflow-status").disabled, false);
    const filter = doc.getElementById("creatorStatusFilter");
    filter.value = "rejected";
    filter.dispatchEvent(new window.Event("change", { bubbles: true }));
    await new Promise(resolve => setTimeout(resolve, 260));
    assert.equal(doc.querySelectorAll("#creatorListSummaryBody tr").length, 1);
    assert.match(doc.getElementById("creatorListSummaryBody").textContent, /Already rejected/);
  } finally { close(); }
});

test("Creator List can hide paid, ongoing, and rejected creators", async () => {
  const { window, close } = await openPage({
    initialCreators: [
      { id: "00000000-0000-4000-8000-000000000002", name: "Paid creator", instagram_username: "paid_creator", followers_count: "1500", execution_advance: "1000" },
      { id: "00000000-0000-4000-8000-000000000003", name: "Ongoing creator", instagram_username: "ongoing_creator", followers_count: "1600", approach_completed: true, negotiation_decision: "awaiting_founder_confirmation" },
      { id: "00000000-0000-4000-8000-000000000006", name: "Payment pending creator", instagram_username: "payment_pending_creator", followers_count: "1750", approach_completed: true, negotiation_completed: true, negotiation_decision: "founder_confirmed", execution_saved_at: "2026-10-30T10:00:00.000Z" },
      { id: "00000000-0000-4000-8000-000000000004", name: "Rejected creator", instagram_username: "rejected_creator", followers_count: "1700", quotation_status: "declined" },
      { id: "00000000-0000-4000-8000-000000000005", name: "Action creator", instagram_username: "action_creator", followers_count: "1800" }
    ]
  });
  try {
    const doc = window.document;
    doc.getElementById("creatorDirectoryTab").click();
    const filter = doc.getElementById("creatorStatusFilter");
    assert.ok(filter);
    filter.value = "needs_action";
    filter.dispatchEvent(new window.Event("change", { bubbles: true }));
    await new Promise(resolve => setTimeout(resolve, 260));
    assert.equal(doc.querySelectorAll("#creatorListSummaryBody tr").length, 2);
    assert.match(doc.getElementById("creatorListSummaryBody").textContent, /Action creator/);
    assert.match(doc.getElementById("creatorListSummaryBody").textContent, /Payment pending creator/);
    assert.equal([...doc.querySelectorAll("#creatorList .creator-card")].filter(card => !card.hidden).length, 2);
    assert.match(doc.getElementById("creatorCount").textContent, /2 matching creators/);
    filter.value = "ongoing_deal";
    filter.dispatchEvent(new window.Event("change", { bubbles: true }));
    await new Promise(resolve => setTimeout(resolve, 260));
    assert.equal(doc.querySelectorAll("#creatorListSummaryBody tr").length, 1);
    assert.match(doc.getElementById("creatorListSummaryBody").textContent, /Ongoing creator/);
    assert.equal(doc.getElementById("creatorListSummaryBody").textContent.includes("Payment pending creator"), false);
  } finally { close(); }
});

test("Creator List filters by content category and removes the Payment Made filter", async () => {
  const { window, close } = await openPage({
    initialCreators: [
      { id: "00000000-0000-4000-8000-000000000012", name: "Fashion creator", instagram_username: "fashion_creator", followers_count: "1500", content_categories: ["Fashion & Beauty"] },
      { id: "00000000-0000-4000-8000-000000000013", name: "Travel creator", instagram_username: "travel_creator", followers_count: "1600", content_categories: ["Travel"] }
    ]
  });
  try {
    const doc = window.document;
    doc.getElementById("creatorDirectoryTab").click();
    assert.equal([...doc.getElementById("creatorStatusFilter").options].some(option => option.value === "payment_made"), false);
    const categoryFilter = doc.getElementById("creatorCategoryFilter");
    assert.ok([...categoryFilter.options].some(option => option.value === "Fashion & Beauty"));
    categoryFilter.value = "Fashion & Beauty";
    categoryFilter.dispatchEvent(new window.Event("change", { bubbles: true }));
    await new Promise(resolve => setTimeout(resolve, 260));
    assert.equal(doc.querySelectorAll("#creatorListSummaryBody tr").length, 1);
    assert.match(doc.getElementById("creatorListSummaryBody").textContent, /Fashion creator/);
    assert.equal(doc.getElementById("creatorListSummaryBody").textContent.includes("Travel creator"), false);
  } finally { close(); }
});

test("Creator category filter deduplicates case variants", async () => {
  const { window, close } = await openPage({
    initialCreators: [{
      id: "00000000-0000-4000-8000-000000000014", name: "Lifestyle creator", instagram_username: "lifestyle_creator",
      followers_count: "1500", content_categories: ["Lifestyle", "lifestyle"]
    }]
  });
  try {
    const doc = window.document;
    doc.getElementById("creatorDirectoryTab").click();
    const lifestyleOptions = [...doc.getElementById("creatorCategoryFilter").options]
      .filter(option => option.value.toLowerCase() === "lifestyle");
    assert.equal(lifestyleOptions.length, 1);
  } finally { close(); }
});

test("Creator List pagination exposes Previous page after moving forward", async () => {
  const firstPage = Array.from({ length: 10 }, (_, index) => ({
    id: `page-one-${index}`,
    name: `Page one ${index}`,
    instagram_username: `page_one_${index}`,
    followers_count: "100"
  }));
  const { window, close } = await openPage({
    creatorPages: {
      0: { data: firstPage, total: 11, hasMore: true },
      10: { data: [{ id: "page-two", name: "Page two", instagram_username: "page_two", followers_count: "200" }], total: 11, hasMore: false }
    }
  });
  try {
    const doc = window.document;
    doc.getElementById("creatorDirectoryTab").click();
    await new Promise(resolve => setImmediate(resolve));
    for (let attempt = 0; attempt < 30 && !doc.getElementById("creatorListSummaryCount").textContent.includes("11"); attempt++) {
      await new Promise(resolve => setImmediate(resolve));
    }
    const next = doc.getElementById("creatorListSummaryMore");
    const previous = doc.getElementById("creatorListSummaryPrevious");
    assert.equal(next.hidden, false);
    assert.equal(previous.hidden, true);
    next.click();
    await new Promise(resolve => setImmediate(resolve));
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(previous.hidden, false);
    assert.equal(next.hidden, true);
    assert.match(doc.getElementById("creatorListSummaryBody").textContent, /Page two/);
    previous.click();
    await new Promise(resolve => setImmediate(resolve));
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(previous.hidden, true);
    assert.equal(next.hidden, false);
    assert.match(doc.getElementById("creatorListSummaryBody").textContent, /Page one 0/);
  } finally { close(); }
});

test("Founder Approval shows a glowing count for pending approval requests", async () => {
  const { window, close } = await openPage({
    initialCreators: [
    { id: "00000000-0000-4000-8000-000000000002", name: "Aanya", instagram_username: "aanya", followers_count: "1500", negotiation_decision: "awaiting_founder_confirmation" },
    { id: "00000000-0000-4000-8000-000000000003", name: "Rohan", instagram_username: "rohan", followers_count: "1800", negotiation_decision: "above_closing_rate", negotiation_next_action: "send_request_to_anshul" }
    ],
    workDirectory: [
      { id: "pending-work-1", founder_decision: "pending", title: "Aanya work", creator: { name: "Aanya", creator_team: "SOCIAL" } },
      { id: "pending-work-2", founder_decision: "pending", title: "Rohan work", creator: { name: "Rohan", creator_team: "MARKETING" } }
    ]
  });
  try {
    const doc = window.document;
    await new Promise(resolve => setImmediate(resolve));
    for (let attempt = 0; attempt < 30 && doc.getElementById("founderApprovalCount").textContent !== "2"; attempt++) {
      await new Promise(resolve => setImmediate(resolve));
    }
    const button = doc.getElementById("newCreatorDashboardBtn");
    assert.match(button.textContent, /Founder Decision Dashboard/);
    assert.equal(doc.getElementById("founderApprovalCount").hidden, false);
    assert.equal(doc.getElementById("founderApprovalCount").textContent, "2");
    assert.equal(button.classList.contains("creator-hero__action-button--founder-alert"), true);
  } finally { close(); }
});

test("Founder Approval shows Ad Rights from the saved Approach quote", async () => {
  const { window, close } = await openPage({ initialCreators: [
    {
      id: "00000000-0000-4000-8000-000000000002",
      name: "Paid Ad Rights creator",
      instagram_username: "paid_ad_rights",
      followers_count: "1500",
      quotation: "13000.00",
      ad_rights_total: "3000.00",
      first_quote: { videos: [{ video_cost: "10000.00", ad_rights_months: null, ad_rights_amount: null }], ad_rights: [{ months: "3", amount: "1000.00" }] },
      negotiation_decision: "awaiting_founder_confirmation"
    },
    {
      id: "00000000-0000-4000-8000-000000000003",
      name: "No Ad Rights creator",
      instagram_username: "no_ad_rights",
      followers_count: "1800",
      quotation: "10000.00",
      ad_rights_total: "0.00",
      first_quote: { videos: [{ video_cost: "10000.00", ad_rights_months: null, ad_rights_amount: null }], ad_rights: [] },
      negotiation_decision: "above_closing_rate",
      negotiation_next_action: "send_request_to_anshul"
    }
  ] });
  try {
    const doc = window.document;
    doc.getElementById("ongoingDealsBtn").click();
    await new Promise(resolve => setImmediate(resolve));
    assert.match(doc.getElementById("ongoingDealsTable").querySelector("thead").textContent, /Creator Quotation.*Ad Rights.*Our Quotation Limit/);
    const rows = [...doc.querySelectorAll("#ongoingDealsBody tr")];
    assert.equal(rows.length, 2);
    const rowFor = name => rows.find(row => row.cells[0].textContent === name);
    assert.equal(rowFor("Paid Ad Rights creator").cells[5].textContent, "Yes");
    assert.equal(rowFor("No Ad Rights creator").cells[5].textContent, "No");
  } finally { close(); }
});

test("Founder Approval hydrates the original Approach quote when the list row is incomplete", async () => {
  const id = "00000000-0000-4000-8000-000000000009";
  const listCreator = { id, name: "Hydrated creator", instagram_username: "hydrated", followers_count: "1500", negotiation_decision: "awaiting_founder_confirmation" };
  const fullCreator = { ...listCreator, quotation: "10000.00", video_total: "7000.00", ad_rights_total: "3000.00", first_quote: {
    videos: [{ video_cost: "7000", ad_rights_months: null, ad_rights_amount: null }], ad_rights: [{ months: "3", amount: "1000" }]
  } };
  const { window, close } = await openPage({ initialCreators: [listCreator], creatorDetails: { [id]: fullCreator } });
  try {
    const doc = window.document;
    doc.getElementById("ongoingDealsBtn").click();
    await new Promise(resolve => setImmediate(resolve));
    await new Promise(resolve => setImmediate(resolve));
    const row = doc.querySelector("#ongoingDealsBody tr");
    assert.equal(row.cells[4].textContent.includes("₹10,000"), true);
    assert.equal(row.cells[6].textContent, "₹3,000");
    row.cells[4].querySelector(".creator-table-info").focus();
    assert.deepEqual([...row.cells[4].querySelectorAll(".negotiation-history-value")].map(node => node.textContent), ["₹7,000", "₹3,000"]);
  } finally { close(); }
});

test("Founder Approval First Quote info shows original costs, quote fallbacks, zeroes and missing data only in ongoing view", async () => {
  const pending = { negotiation_decision: "awaiting_founder_confirmation", quotation: "13000.00", accepted_quotation_price: "3000.00" };
  const { window, close } = await openPage({ initialCreators: [
    { ...pending, id: "saved", name: "Saved totals", video_total: "10000.00", ad_rights_total: "3000.00", payment_ad_rights_total: "999.00",
      first_quote: { videos: [{ video_cost: "1" }], ad_rights: [{ months: "1", amount: "2" }] } },
    { ...pending, id: "fallback", name: "Saved rows", video_total: null, ad_rights_total: null,
      first_quote: { videos: [{ video_cost: "7000", ad_rights_months: "2", ad_rights_amount: "500" }, { video_cost: "3000" }], ad_rights: [{ months: "4", amount: "500" }] } },
    { ...pending, id: "zero", name: "Recorded zero", video_total: "0.00", ad_rights_total: 0 },
    { ...pending, id: "missing", name: "Not recorded" },
    { ...pending, id: "empty", name: "Empty quote", first_quote: { videos: [{ video_cost: null }], ad_rights: [] } },
    { ...pending, id: "accepted", name: "Accepted creator", negotiation_decision: "founder_confirmed", negotiation_completed: true }
  ] });
  try {
    const doc = window.document;
    doc.getElementById("ongoingDealsBtn").click();
    await new Promise(resolve => setImmediate(resolve));
    const rows = [...doc.querySelectorAll("#ongoingDealsBody tr")];
    assert.equal(rows.length, 5);
    const expectedByCreator = new Map([
      ["Saved totals", ["₹10,000", "₹3,000"]],
      ["Saved rows", ["₹10,000", "₹3,000"]],
      ["Recorded zero", ["₹0", "₹0"]],
      ["Not recorded", ["Not recorded", "Not recorded"]],
      ["Empty quote", ["Not recorded", "Not recorded"]]
    ]);
    for (const row of rows) {
      const expected = expectedByCreator.get(row.cells[0].textContent);
      assert.ok(expected, `Unexpected Founder Approval row: ${row.cells[0].textContent}`);
      const cell = row.cells[4];
      const button = cell.querySelector("button.creator-table-info");
      assert.ok(button);
      assert.equal(button.type, "button");
      button.focus();
      assert.equal(doc.activeElement, button);
      const tooltip = doc.getElementById(button.getAttribute("aria-describedby"));
      assert.equal(button.nextElementSibling, tooltip);
      assert.equal(tooltip.getAttribute("role"), "tooltip");
      assert.equal(tooltip.classList.contains("creator-contact-hover"), true);
      assert.equal(tooltip.classList.contains("creator-contact-hover--viewport"), true);
      assert.deepEqual([...tooltip.querySelectorAll(".negotiation-history-label")].map(node => node.textContent), ["Video cost:", "ADRights Cost:"]);
      assert.deepEqual([...tooltip.querySelectorAll(".negotiation-history-value")].map(node => node.textContent), expected);
    }
    const savedTotalsRow = rows.find(row => row.cells[0].textContent === "Saved totals");
    assert.ok(savedTotalsRow);
    assert.doesNotMatch(savedTotalsRow.cells[4].textContent, /999/);
    doc.getElementById("acceptedDealsBtn").click();
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(doc.querySelector("#acceptedDealsBody td:nth-child(5) .creator-table-info"), null);
    assert.ok(doc.querySelector('#acceptedDealsBody button[title="Show negotiation history"]'));
  } finally { close(); }
});

test("Team Dashboard opens and closes the creators directory from its right-side tab", async () => {
  const { window, close } = await openPage({
    initialCreators: [{ id: "00000000-0000-4000-8000-000000000002", name: "Aanya", instagram_username: "aanya", followers_count: "1500", quotation_status: "accepted" }]
  });
  try {
    const doc = window.document;
    const tab = doc.getElementById("creatorDirectoryTab");
    const directory = doc.getElementById("creatorDirectory");
    assert.equal(tab.classList.contains("creator-hero__directory-button"), true);
    assert.equal(tab.hidden, false);
    assert.equal(directory.hidden, true);
    const summaryPanel = doc.getElementById("creatorListPanel");
    assert.equal(summaryPanel.hidden, true);
    assert.equal(tab.getAttribute("aria-expanded"), "false");
    tab.click();
    assert.equal(directory.hidden, false);
    assert.equal(summaryPanel.hidden, false);
    assert.equal(doc.getElementById("ongoingDealsPanel").hidden, true);
    assert.match(summaryPanel.querySelector("thead").textContent, /Name.*Instagram Username.*Handled By.*Relationship.*Latest work status.*Actions/);
    assert.equal(summaryPanel.querySelector("tbody a").getAttribute("href"), "https://www.instagram.com/aanya/");
    const workflowButtons = [...summaryPanel.querySelectorAll("tbody .creator-workflow-status")];
    assert.equal(summaryPanel.querySelectorAll("thead th").length, 6);
    assert.equal(summaryPanel.querySelector("tbody .creator-relationship-select").value, "previously_worked");
    assert.equal(workflowButtons.length, 4);
    assert.deepEqual(workflowButtons.map(button => button.dataset.state), ["incomplete", "incomplete", "incomplete", "incomplete"]);
    assert.equal(workflowButtons[0].disabled, false);
    assert.equal(workflowButtons.slice(1).every(button => button.disabled), true);
    workflowButtons[0].click();
    assert.equal(doc.getElementById("approachDialog").open, true);
    assert.equal(doc.getElementById("approachPrevBtn").disabled, true);
    assert.equal(doc.getElementById("approachNextBtn").disabled, true);
    assert.equal(doc.querySelectorAll("#approachQuoteRows [data-approach-video-row]").length, 1);
    doc.getElementById("addApproachVideoBtn").click();
    assert.equal(doc.querySelectorAll("#approachQuoteRows [data-approach-video-row]").length, 2);
    doc.getElementById("approachVideoCost2").value = "5000";
    doc.getElementById("addApproachAdRightsBtn").click();
    assert.equal(doc.querySelectorAll("#approachQuoteRows [data-approach-ad-rights-row]").length, 1);
    doc.getElementById("additionalApproachAdRights1Months").value = "6";
    doc.getElementById("additionalApproachAdRights1Amount").value = "3000";
    doc.getElementById("approachConceptIdea").value = "Launch concept";
    doc.getElementById("approachConceptLink").value = "https://example.com/concept";
    doc.getElementById("approachScriptLink").value = "https://example.com/script";
    doc.getElementById("approachVideoCost1").value = "12000";
    doc.getElementById("approachRemarks").value = "Send the first draft after approval.";
    doc.getElementById("approachDate").value = "2026-10-28";
    doc.getElementById("approachVia").value = "whatsapp";
    const communicationFilesInput = doc.getElementById("approachCommunicationFiles");
    const screenshotOne = new window.File(["one"], "whatsapp-1.png", { type: "image/png" });
    const screenshotTwo = new window.File(["two"], "whatsapp-2.pdf", { type: "application/pdf" });
    Object.defineProperty(communicationFilesInput, "files", { configurable: true, value: [screenshotOne, screenshotTwo] });
    communicationFilesInput.dispatchEvent(new window.Event("change", { bubbles: true }));
    assert.match(doc.getElementById("approachCommunicationFileList").textContent, /whatsapp-1\.png/);
    assert.match(doc.getElementById("approachCommunicationFileList").textContent, /whatsapp-2\.pdf/);
    doc.getElementById("approachVideoCost1").dispatchEvent(new window.Event("input", { bubbles: true }));
    assert.deepEqual([...doc.querySelectorAll("#approachQuoteTotals .creator-quote-total > span")].map(cell => cell.textContent), ["Video Total", "AD Rights Total", "Creator Quotation"]);
    assert.match(doc.getElementById("approachQuoteTotals").textContent, /Video Total₹17,000AD Rights Total₹18,000/);
    assert.equal(doc.getElementById("approachQuotation").value, "35000");
    doc.getElementById("saveApproachBtn").click();
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(doc.getElementById("approachDialog").open, false);
    let refreshedWorkflowButtons = [...summaryPanel.querySelectorAll("tbody .creator-workflow-status")];
    assert.equal(refreshedWorkflowButtons[0].dataset.state, "complete");
    assert.equal(refreshedWorkflowButtons[1].disabled, false);
    assert.match(doc.getElementById("creatorStatus").textContent, /Approach saved for Aanya/);
    refreshedWorkflowButtons[0].click();
    assert.equal(doc.getElementById("approachConceptIdea").disabled, true);
    assert.equal(doc.getElementById("approachVideoCost1").disabled, true);
    assert.equal(doc.getElementById("addApproachVideoBtn").disabled, true);
    assert.equal(doc.getElementById("addApproachAdRightsBtn").disabled, true);
    assert.equal(doc.getElementById("saveApproachBtn").disabled, true);
    assert.equal(doc.getElementById("approachRemarks").value, "Send the first draft after approval.");
    assert.equal(doc.getElementById("approachDate").value, "2026-10-28");
    assert.equal(doc.getElementById("approachVia").value, "whatsapp");
    assert.equal(doc.getElementById("approachCommunicationFiles").disabled, true);
    assert.equal(doc.getElementById("approachCommunicationDropzone").classList.contains("is-disabled"), true);
    assert.match(doc.getElementById("approachCommunicationFileList").textContent, /whatsapp-1\.png/);
    assert.match(doc.getElementById("approachCommunicationFileList").textContent, /whatsapp-2\.pdf/);
    assert.equal(doc.querySelectorAll("#approachQuoteRows [data-approach-video-row]").length, 2);
    assert.equal(doc.getElementById("approachVideoCost1").value, "12000");
    assert.equal(doc.getElementById("approachVideoCost2").value, "5000");
    assert.equal(doc.querySelectorAll("#approachQuoteRows [data-approach-ad-rights-row]").length, 1);
    assert.equal(doc.getElementById("additionalApproachAdRights1Months").value, "6");
    assert.match(doc.getElementById("approachQuoteTotals").textContent, /AD Rights Total₹18,000/);
    assert.match(doc.getElementById("approachQuoteTotals").textContent, /Video Total₹17,000AD Rights Total₹18,000/);
    assert.equal(doc.getElementById("approachQuotation").value, "35000");
    assert.match(doc.getElementById("approachSaveDate").textContent, /Saved at:/);
    assert.equal(doc.getElementById("approachPrevBtn").disabled, true);
    assert.equal(doc.getElementById("approachNextBtn").disabled, false);
    doc.getElementById("approachNextBtn").click();
    assert.equal(doc.getElementById("negotiationDialog").open, true);
    assert.equal(doc.getElementById("negotiationPrevBtn").disabled, false);
    assert.equal(doc.getElementById("negotiationNextBtn").disabled, true);
    doc.getElementById("negotiationPrevBtn").click();
    assert.equal(doc.getElementById("approachDialog").open, true);
    doc.getElementById("cancelApproachBtn").click();
    assert.equal(summaryPanel.querySelector("tbody .creator-table-action").textContent, "View");
    assert.equal(tab.textContent, "Creator List");
    assert.equal(tab.getAttribute("aria-expanded"), "true");
    tab.click();
    assert.equal(directory.hidden, true);
    assert.equal(tab.textContent, "Creator List");
    doc.querySelector('[data-team-dashboard-tab="marketing"]').click();
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(tab.hidden, false);
  } finally { close(); }
});

test("Negotiation calculates the 30 percent closing rate and enables the matching decision", async () => {
  const creator = {
    id: "00000000-0000-4000-8000-000000000002",
    name: "Aanya",
    instagram_username: "aanya",
    followers_count: "1500",
    approach_completed: true,
    quotation: "10000.00",
    first_quote: { videos: [{ video_cost: "10000.00", ad_rights_months: null, ad_rights_amount: null }], ad_rights: [] }
  };
  const { window, calls, close } = await openPage({ initialCreators: [creator] });
  try {
    const doc = window.document;
    doc.getElementById("creatorDirectoryTab").click();
    const summaryPanel = doc.getElementById("creatorListPanel");
    const workflowButtons = [...summaryPanel.querySelectorAll("tbody .creator-workflow-status")];
    assert.equal(workflowButtons[0].dataset.state, "complete");
    assert.equal(workflowButtons[1].disabled, false);
    workflowButtons[1].click();
    assert.equal(doc.getElementById("negotiationDialog").open, true);
    assert.equal(doc.querySelector("#negotiationForm .creator-grid").classList.contains("creator-grid--three"), true);
    assert.equal(doc.getElementById("negotiationFirstQuote").value, "10000");
    assert.equal(doc.getElementById("negotiationHighestClosingRate").value, "3000");
    assert.equal(doc.getElementById("negotiationProceedBtn").disabled, true);
    assert.equal(doc.getElementById("negotiationHigherBtn").disabled, true);
    assert.equal(doc.getElementById("negotiationPrevBtn").disabled, false);
    assert.equal(doc.getElementById("negotiationNextBtn").disabled, true);

    const negotiatedRate = doc.getElementById("negotiationNegotiatedRate");
    negotiatedRate.value = "2500";
    negotiatedRate.dispatchEvent(new window.Event("input", { bubbles: true }));
    assert.equal(doc.getElementById("negotiationProceedBtn").disabled, false);
    assert.equal(doc.getElementById("negotiationProceedBtn").textContent, "Accept");
    assert.equal(doc.getElementById("negotiationHigherBtn").disabled, true);
    doc.getElementById("negotiationProceedBtn").click();
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(doc.getElementById("negotiationDialog").open, false);
    const refreshedWorkflowButtons = [...summaryPanel.querySelectorAll("tbody .creator-workflow-status")];
    assert.equal(refreshedWorkflowButtons[1].dataset.state, "complete");
    assert.equal(refreshedWorkflowButtons[2].disabled, false);
    assert.equal(refreshedWorkflowButtons[3].disabled, true);
    const teamNegotiationCalls = calls.filter(call => call.url.endsWith("/negotiation") && call.options?.method === "PATCH");
    assert.equal(teamNegotiationCalls.length, 1);
    const payload = JSON.parse(teamNegotiationCalls[0].options.body);
    assert.equal(payload.negotiation_decision, "team_accepted");
    assert.equal(payload.negotiation_next_action, "execution");
    assert.equal(payload.accepted_quotation_price, "2500");
    assert.equal(payload.negotiation_completed, true);
    assert.equal(doc.getElementById("founderApprovalCount").hidden, true);
    return;

    refreshedWorkflowButtons[1].click();
    const reopenedRate = doc.getElementById("negotiationNegotiatedRate");
    reopenedRate.value = "3500";
    reopenedRate.dispatchEvent(new window.Event("input", { bubbles: true }));
    assert.equal(doc.getElementById("negotiationProceedBtn").disabled, true);
    assert.equal(doc.getElementById("negotiationHigherBtn").disabled, false);
    doc.getElementById("negotiationHigherBtn").click();
    assert.equal(doc.getElementById("negotiationEscalationActions").hidden, false);
    assert.equal(doc.getElementById("sendRequestToAnshulBtn").textContent, "Send Request to Anshul Sir");
    assert.equal(doc.getElementById("renegotiateBtn").textContent, "Renegotiate");
    doc.getElementById("renegotiateBtn").click();
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(doc.getElementById("negotiationDialog").open, true);
    assert.equal(doc.getElementById("quotationRoundsPanel").hidden, false);
    assert.equal(doc.querySelectorAll("#quotationRoundsRows [data-quotation-round-row]").length, 1);
    assert.match(doc.getElementById("quotationRoundsRows").textContent, /Second Quotation/);
    const secondQuotationPrice = doc.getElementById("quotationPrice2");
    secondQuotationPrice.value = "3500";
    secondQuotationPrice.dispatchEvent(new window.Event("input", { bubbles: true }));
    assert.equal(doc.querySelector("[data-quotation-action='accepted']").textContent, "Accept");
    assert.equal(doc.querySelector("[data-quotation-action='accepted']").disabled, true);
    assert.equal(doc.querySelector("[data-quotation-action='rejected']"), null);
    doc.querySelector("[data-quotation-action='renegotiate']").click();
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(doc.querySelectorAll("#quotationRoundsRows [data-quotation-round-row]").length, 2);
    assert.match(doc.getElementById("quotationRoundsRows").textContent, /Third Quotation/);
    doc.getElementById("quotationPrice3").value = "3000";
    doc.getElementById("quotationPrice3").dispatchEvent(new window.Event("input", { bubbles: true }));
    assert.equal(doc.querySelectorAll("[data-quotation-action='accepted']")[1].disabled, false);
    doc.querySelectorAll("[data-quotation-action='accepted']")[1].click();
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(doc.getElementById("negotiationDialog").open, false);
    assert.equal(doc.getElementById("quotationRoundsPanel").hidden, true);
    refreshedWorkflowButtons = [...summaryPanel.querySelectorAll("tbody .creator-workflow-status")];
    assert.equal(refreshedWorkflowButtons[1].dataset.state, "incomplete");
    assert.equal(refreshedWorkflowButtons[2].disabled, true);
    assert.equal(refreshedWorkflowButtons[3].disabled, true);
    const negotiationCalls = calls.filter(call => call.url.endsWith("/negotiation") && call.options?.method === "PATCH");
    assert.equal(negotiationCalls.length, 4);
    const inRangePayload = JSON.parse(negotiationCalls[0].options.body);
    assert.equal(inRangePayload.negotiation_decision, "awaiting_founder_confirmation");
    assert.equal(inRangePayload.accepted_quotation_number, 1);
    assert.equal(inRangePayload.accepted_quotation_price, "2500");
    assert.equal(inRangePayload.negotiation_completed, false);
    const acceptedPayload = JSON.parse(negotiationCalls.at(-1).options.body);
    assert.equal(acceptedPayload.negotiation_decision, "awaiting_founder_confirmation");
    assert.equal(acceptedPayload.negotiation_next_action, "founder_confirmation");
    assert.equal(acceptedPayload.accepted_quotation_number, 3);
    assert.equal(acceptedPayload.accepted_quotation_price, "3000");
    assert.equal(acceptedPayload.negotiation_completed, false);
    assert.equal(acceptedPayload.payment_available, false);
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(doc.getElementById("founderApprovalCount").hidden, false);
    assert.equal(doc.getElementById("founderApprovalCount").textContent, "1");
    assert.equal(doc.getElementById("ongoingDealsBtn").classList.contains("creator-hero__action-button--founder-alert"), true);

    doc.getElementById("ongoingDealsBtn").click();
    assert.equal(doc.getElementById("ongoingDealsBtn").getAttribute("aria-expanded"), "true");
    await new Promise(resolve => setImmediate(resolve));
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(doc.getElementById("ongoingDealsPanel").hidden, false);
    assert.equal(summaryPanel.hidden, true);
    assert.match(doc.getElementById("ongoingDealsTable").textContent, /Aanya.*₹10,000.*₹3,000.*Third Quotation.*Awaiting Founder/);
    const historyButton = doc.querySelector('#ongoingDealsBody button[title="Show negotiation history"]');
    assert.ok(historyButton);
    assert.match(historyButton.nextElementSibling.textContent, /Initial Negotiated Rate:₹3,500Second Quotation:₹3,500\(Re-Negotiated\)Third Quotation:₹3,000\(Accepted\)/);
    const confirmButton = [...doc.querySelectorAll("#ongoingDealsBody button")]
      .find(button => button.textContent === "Accept");
    assert.ok(confirmButton);
    assert.match(confirmButton.title, /₹3,000/);
    confirmButton.click();
    await new Promise(resolve => setImmediate(resolve));
    refreshedWorkflowButtons = [...summaryPanel.querySelectorAll("tbody .creator-workflow-status")];
    assert.equal(refreshedWorkflowButtons[1].dataset.state, "complete");
    assert.equal(refreshedWorkflowButtons[2].disabled, false);
    assert.equal(refreshedWorkflowButtons[3].disabled, true);
    assert.equal(calls.filter(call => call.url.endsWith("/negotiation/founder-confirmation") && call.options?.method === "PATCH").length, 1);
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(doc.getElementById("founderApprovalCount").hidden, true);
    doc.getElementById("closeOngoingDealsBtn").click();
    assert.equal(doc.getElementById("ongoingDealsBtn").getAttribute("aria-expanded"), "false");
    await new Promise(resolve => setImmediate(resolve));
    doc.getElementById("creatorDirectoryTab").click();
    assert.equal(summaryPanel.hidden, false);
    assert.equal(doc.getElementById("ongoingDealsPanel").hidden, true);
  } finally { close(); }
});

test("Negotiation accepts a later quotation using that round's price", async () => {
  const creator = {
    id: "00000000-0000-4000-8000-000000000002",
    name: "Heisenberg",
    instagram_username: "heisenberg",
    followers_count: "1500",
    approach_completed: true,
    quotation: "21000.00",
    first_quote: { videos: [{ video_cost: "21000.00" }], ad_rights: [] },
    negotiated_rate: "7000.00",
    negotiation_decision: "above_closing_rate",
    negotiation_next_action: "renegotiate",
    negotiation_rounds: [{ quotation_number: 2, price: "5000.00", status: "pending" }],
    negotiation_completed: false
  };
  const { window, calls, close } = await openPage({ initialCreators: [creator] });
  try {
    const doc = window.document;
    doc.getElementById("creatorDirectoryTab").click();
    [...doc.querySelectorAll("#creatorListSummaryBody .creator-workflow-status")][1].click();
    const accept = doc.querySelector("#quotationRoundsRows [data-quotation-action='accepted']");
    assert.equal(accept.disabled, false);
    accept.click();
    await new Promise(resolve => setImmediate(resolve));
    const payload = JSON.parse(calls.find(call => call.url.endsWith("/negotiation") && call.options?.method === "PATCH").options.body);
    assert.equal(payload.negotiated_rate, "5000");
    assert.equal(payload.negotiation_decision, "team_accepted");
    assert.equal(payload.accepted_quotation_number, 2);
    assert.equal(payload.accepted_quotation_price, "5000");
  } finally { close(); }
});

test("Founder-confirmed workflow Negotiation columns restore history and Execution access", async () => {
  const { window, close } = await openPage({ initialCreators: [{
    id: "00000000-0000-4000-8000-000000000002",
    name: "Aanya",
    instagram_username: "aanya",
    followers_count: "1500",
    approach_completed: true,
    quotation: "10000.00",
    negotiated_rate: "5000.00",
    negotiation_decision: "founder_confirmed",
    negotiation_next_action: "execution",
    negotiation_rounds: [
      { quotation_number: 2, price: "5000.00", status: "renegotiate" },
      { quotation_number: 3, price: "3000.00", status: "accepted" }
    ],
    accepted_quotation_number: 3,
    accepted_quotation_price: "3000.00",
    negotiation_completed: true,
    negotiation_saved_at: "2026-10-28T13:00:00.000Z",
    payment_available: false
  }] });
  try {
    const doc = window.document;
    doc.getElementById("creatorDirectoryTab").click();
    const buttons = [...doc.querySelectorAll("#creatorListSummaryBody .creator-workflow-status")];
    assert.equal(buttons[1].dataset.state, "complete");
    assert.equal(buttons[2].disabled, false);
    assert.equal(buttons[3].disabled, true);
    buttons[1].click();
    assert.equal(doc.getElementById("negotiationNegotiatedRate").value, "5000.00");
    assert.equal(doc.getElementById("negotiationNegotiatedRate").disabled, true);
    assert.equal(doc.getElementById("negotiationProceedBtn").disabled, true);
    assert.equal(doc.getElementById("negotiationHigherBtn").disabled, true);
    assert.equal(doc.getElementById("quotationRoundsPanel").hidden, false);
    assert.match(doc.getElementById("quotationRoundsRows").textContent, /Second Quotation.*Third Quotation/);
    assert.match(doc.getElementById("quotationRoundsRows").textContent, /Re-Negotiated/);
    assert.equal(doc.querySelector("#quotationRoundsRows [data-quotation-round-row]:nth-child(2) [data-quotation-action='accepted']").classList.contains("creator-button--success"), true);
    assert.equal(doc.querySelector("#quotationRoundsRows .quotation-round-status.accepted"), null);
    assert.equal(doc.getElementById("quotationPrice2").disabled, true);
    assert.equal(doc.querySelector("[data-quotation-action='accepted']").disabled, true);
    assert.equal(doc.querySelector("[data-quotation-action='renegotiate']").disabled, true);
    doc.getElementById("closeNegotiationBtn").click();
    await new Promise(resolve => setImmediate(resolve));
  } finally { close(); }
});

test("Execution opens the frontend execution and cost form while Payment stays disabled", async () => {
  const { window, close } = await openPage({ initialCreators: [{
    id: "00000000-0000-4000-8000-000000000002",
    name: "Aanya",
    instagram_username: "aanya",
    followers_count: "1500",
    quotation: "10000.00",
    approach_completed: true,
    negotiation_completed: true,
    negotiation_decision: "founder_confirmed",
    negotiation_next_action: "execution",
    accepted_quotation_price: "4500.00",
    payment_available: false
  }] });
  try {
    const doc = window.document;

    doc.getElementById("creatorDirectoryTab").click();
    const workflowButtons = [...doc.querySelectorAll("#creatorListSummaryBody .creator-workflow-status")];
    assert.equal(workflowButtons[2].disabled, false);
    assert.equal(workflowButtons[3].disabled, true);
    workflowButtons[2].click();
    assert.equal(doc.getElementById("paymentDialog").open, true);
    assert.equal(doc.getElementById("paymentCreatorSelect"), null);
    assert.equal(doc.getElementById("paymentCreatorName").textContent, "Aanya");
    assert.equal(doc.getElementById("creatorAdvanceDate"), null);
    assert.equal(doc.getElementById("creatorAdvancePaid"), null);
    for (const id of [
      "paymentNegotiationClosedAt", "paymentContractUpload", "paymentProductRows",
      "paymentTrackingLink", "paymentDispatchDate", "paymentProductReachedDate",
      "paymentExecutionLink", "paymentExecutionDate", "paymentAdvanceAmount", "paymentRemainingAmount",
      "paymentProductCost", "paymentCreatorCost", "paymentDeliveryCost", "paymentTotalCost"
    ]) assert.ok(doc.getElementById(id), `Missing ${id}`);
    await new Promise(resolve => setImmediate(resolve));
    const productRows = doc.querySelectorAll("#paymentProductRows .payment-product-row");
    assert.equal(productRows.length, 1);
    productRows[0].querySelector(".payment-product-select").value = "Sample Product";
    productRows[0].querySelector(".payment-product-quantity").value = "3";
    productRows[0].querySelector(".payment-product-quantity").dispatchEvent(new window.Event("input", { bubbles: true }));
    assert.equal(doc.getElementById("paymentProductQuantitySummary").textContent, "Total items: 3");
    doc.getElementById("addPaymentProductBtn").click();
    const updatedProductRows = doc.querySelectorAll("#paymentProductRows .payment-product-row");
    assert.equal(updatedProductRows.length, 2);
    updatedProductRows[1].querySelector(".payment-product-select").value = "Travel Kit";
    updatedProductRows[1].querySelector(".payment-product-quantity").value = "2";
    updatedProductRows[1].querySelector(".payment-product-quantity").dispatchEvent(new window.Event("input", { bubbles: true }));
    assert.equal(doc.getElementById("paymentProductQuantitySummary").textContent, "Total items: 5");
    doc.getElementById("paymentProductCost").value = "100";
    doc.getElementById("paymentDeliveryCost").value = "50";
    doc.getElementById("paymentAdvanceAmount").value = "75";
    doc.getElementById("paymentProductCost").dispatchEvent(new window.Event("input", { bubbles: true }));
    assert.equal(doc.getElementById("paymentTotalCost").value, "4650.00");
    assert.equal(doc.getElementById("paymentRemainingAmount").value, "4425.00");
    await new Promise(resolve => setImmediate(resolve));
  } finally { close(); }
});

test("Execution form saves its multipart payload through the Supabase gateway", async () => {
  const { window, calls, close } = await openPage({ initialCreators: [{
    id: "00000000-0000-4000-8000-000000000002",
    name: "Aanya",
    instagram_username: "aanya",
    followers_count: "1500",
    quotation: "10000.00",
    approach_completed: true,
    negotiation_completed: true,
    negotiation_decision: "founder_confirmed",
    negotiation_next_action: "execution",
    accepted_quotation_price: "4500.00",
    payment_available: false
  }] });
  try {
    const doc = window.document;
    doc.getElementById("creatorDirectoryTab").click();
    [...doc.querySelectorAll("#creatorListSummaryBody .creator-workflow-status")][2].click();
    await new Promise(resolve => setImmediate(resolve));
    const productRow = doc.querySelector("#paymentProductRows .payment-product-row");
    productRow.querySelector(".payment-product-select").value = "Sample Product";
    productRow.querySelector(".payment-product-quantity").value = "3";
    Object.defineProperty(doc.getElementById("paymentContractUpload"), "files", {
      configurable: true,
      value: [new window.File(["signed contract"], "signed-contract.pdf", { type: "application/pdf" })]
    });
    doc.getElementById("paymentTrackingLink").value = "https://tracking.example.com/order/123";
    doc.getElementById("paymentDispatchDate").value = "2026-10-29";
    doc.getElementById("paymentProductReachedDate").value = "2026-10-31";
    doc.getElementById("paymentExecutionLink").value = "https://instagram.com/reel/123";
    doc.getElementById("paymentExecutionDate").value = "2026-11-01";
    doc.getElementById("paymentProductCost").value = "100";
    doc.getElementById("paymentDeliveryCost").value = "50";
    doc.getElementById("paymentAdvanceAmount").value = "1000";
    doc.getElementById("paymentForm").reportValidity = () => true;
    doc.getElementById("paymentForm").dispatchEvent(new window.Event("submit", { bubbles: true, cancelable: true }));
    await new Promise(resolve => setImmediate(resolve));
    const saveCall = calls.find(call => call.url.endsWith("/execution"));
    assert.ok(saveCall);
    assert.equal(saveCall.options.method, "PATCH");
    assert.equal(saveCall.options.body.get("products"), JSON.stringify([{ component_name: "Sample Product", quantity: 3 }]));
    assert.equal(saveCall.options.body.get("dispatch_date"), "2026-10-29");
    assert.equal(doc.querySelectorAll("#creatorListSummaryBody .creator-workflow-status")[2].dataset.state, "complete", doc.getElementById("paymentFormError").textContent);
    assert.equal(doc.getElementById("paymentDialog").open, false);
    assert.equal(doc.getElementById("creatorPaymentDialog").open, true);
    assert.equal(doc.getElementById("paymentContractPreview").hidden, false);
    assert.match(doc.getElementById("creatorStatus").textContent, /Complete the Payment details next/);
  } finally { close(); }
});

test("Payment form reuses the Execution contract and allows optional payment terms", async () => {
  const { window, calls, close } = await openPage({ initialCreators: [{
    id: "00000000-0000-4000-8000-000000000002",
    name: "Aanya",
    instagram_username: "aanya",
    followers_count: "1500",
    quotation: "10000.00",
    approach_completed: true,
    negotiation_completed: true,
    negotiation_decision: "founder_confirmed",
    negotiation_next_action: "execution",
    accepted_quotation_price: "1000.00",
    execution_saved_at: "2026-10-29T15:00:00.000Z",
    execution_contract_path: "creator-execution-contracts/11111111-1111-4111-8111-111111111111-signed-contract.pdf",
    execution_contract_file_name: "signed-contract.pdf",
    execution_date: "2026-11-01",
    execution_advance: "100.00",
    execution_remaining: "900.00"
  }] });
  try {
    const doc = window.document;
    doc.getElementById("creatorDirectoryTab").click();
    [...doc.querySelectorAll("#creatorListSummaryBody .creator-workflow-status")][3].click();
    await new Promise(resolve => setImmediate(resolve));
    await new Promise(resolve => setImmediate(resolve));
    const form = doc.getElementById("creatorPaymentForm");
    assert.equal(doc.querySelector("label[for='paymentContractDate']").textContent, "Date of Execution");
    assert.equal(doc.getElementById("paymentContractDate").value, "2026-11-01");
    assert.equal(doc.getElementById("paymentContractDate").readOnly, true);
    assert.equal(doc.getElementById("creatorPaymentTerms").value, "10% Advance Given");
    form.reportValidity = () => Boolean(
      doc.getElementById("paymentContractDate").value &&
      doc.getElementById("creatorUnpaidDate").value &&
      doc.getElementById("creatorInvoiceUpload").files.length
    );
    form.dispatchEvent(new window.Event("submit", { bubbles: true, cancelable: true }));
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(calls.some(call => call.url.endsWith("/payment")), false);

    Object.defineProperty(doc.getElementById("creatorInvoiceUpload"), "files", {
      configurable: true,
      value: [new window.File(["invoice"], "invoice.pdf", { type: "application/pdf" })]
    });
    doc.getElementById("creatorPaymentTerms").value += "; remaining after content approval";
    doc.getElementById("creatorUnpaidDate").value = "2026-11-01";
    form.dispatchEvent(new window.Event("submit", { bubbles: true, cancelable: true }));
    await new Promise(resolve => setImmediate(resolve));
    const saveCall = calls.find(call => call.url.endsWith("/payment"));
    assert.ok(saveCall);
    assert.equal(saveCall.options.method, "PATCH");
    assert.equal(saveCall.options.body.get("contract_date"), "2026-11-01");
    assert.equal(saveCall.options.body.get("payment_terms"), "10% Advance Given; remaining after content approval");
    assert.equal(saveCall.options.body.get("unpaid_payment_date"), "2026-11-01");
    assert.equal(saveCall.options.body.get("signed_contract"), null);
    assert.equal(doc.getElementById("creatorPaymentDialog").open, false);
    assert.equal([...doc.querySelectorAll("#creatorListSummaryBody .creator-workflow-status")][3].dataset.state, "complete");
    [...doc.querySelectorAll("#creatorListSummaryBody .creator-workflow-status")][3].click();
    await new Promise(resolve => setImmediate(resolve));
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(doc.getElementById("creatorInvoiceUpload").hidden, false);
    assert.equal(doc.getElementById("saveCreatorPaymentBtn").hidden, false);
    assert.equal(doc.getElementById("creatorPaymentTerms").disabled, false);
    assert.equal(doc.getElementById("creatorUnpaidAmount").readOnly, false);
    assert.equal(doc.getElementById("paymentContractPreview").hidden, false);
    assert.equal(doc.getElementById("paymentInvoicePreview").hidden, false);
  } finally { close(); }
});

test("Payment Unpaid Balance uses Execution advance, remains editable, and saves the edited value", async () => {
  const creator = savedExecutionCreator({ execution_advance: "100.00", execution_remaining: "900.00" });
  const { window, calls, close } = await openPage({
    initialCreators: [creator],
    paymentSaveResults: [{ execution_remaining: "800.00" }]
  });
  try {
    const doc = window.document;
    doc.getElementById("creatorDirectoryTab").click();
    doc.querySelectorAll("#creatorListSummaryBody .creator-workflow-status")[3].click();
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(doc.getElementById("creatorPaymentQuotation").value, "1000.00");
    assert.equal(doc.getElementById("creatorUnpaidAmount").value, "900.00");
    doc.getElementById("creatorUnpaidAmount").value = "800";
    doc.getElementById("creatorPaymentForm").dispatchEvent(new window.Event("submit", { bubbles: true, cancelable: true }));
    await new Promise(resolve => setImmediate(resolve));
    const saveCall = calls.find(call => call.url.endsWith("/payment"));
    assert.ok(saveCall);
    assert.equal(saveCall.options.body.get("unpaid_amount"), "800");
    doc.querySelectorAll("#creatorListSummaryBody .creator-workflow-status")[3].click();
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(doc.getElementById("creatorUnpaidAmount").value, "800.00");
  } finally { close(); }
});

test("Payment AD Rights calculates immediately, saves one string, and reloads the pair", async () => {
  const creator = savedExecutionCreator();
  const { window, calls, close } = await openPage({
    initialCreators: [creator],
    paymentSaveResults: [{ payment_ad_rights: "100*12=1200" }]
  });
  try {
    const doc = window.document;
    doc.getElementById("creatorDirectoryTab").click();
    doc.querySelectorAll("#creatorListSummaryBody .creator-workflow-status")[3].click();
    await new Promise(resolve => setImmediate(resolve));
    const rate = doc.querySelector("[data-ad-rights-rate]");
    const months = doc.querySelector("[data-ad-rights-months]");
    const total = doc.querySelector("[data-ad-rights-total]");
    rate.value = "100";
    months.value = "12";
    months.dispatchEvent(new window.Event("input", { bubbles: true }));
    assert.equal(total.value, "1200");
    attachPaymentAdRightsInvoice(window, doc.querySelector("[data-ad-rights-row]"));
    doc.getElementById("creatorPaymentForm").dispatchEvent(new window.Event("submit", { bubbles: true, cancelable: true }));
    await new Promise(resolve => setImmediate(resolve));
    const saveCall = calls.find(call => call.url.endsWith("/payment"));
    assert.ok(saveCall);
    assert.equal(saveCall.options.body.get("ad_rights_invoice_version"), "1");
    assert.deepEqual(JSON.parse(saveCall.options.body.get("ad_rights_baseline")), { amounts: null, invoices: [] });
    assert.equal(saveCall.options.body.has("payment_ad_rights"), false);
    [...doc.querySelectorAll("#creatorListSummaryBody .creator-workflow-status")][3].click();
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(doc.querySelector("[data-ad-rights-rate]").value, "100");
    assert.equal(doc.querySelector("[data-ad-rights-months]").value, "12");
    assert.equal(doc.querySelector("[data-ad-rights-total]").value, "1200");
  } finally { close(); }
});

test("Payment AD Rights supports adding and reloading multiple entries", async () => {
  const creator = savedExecutionCreator();
  const { window, calls, close } = await openPage({
    initialCreators: [creator],
    paymentSaveResults: [{ payment_ad_rights: "100*12=1200;250.50*2=501" }]
  });
  try {
    const doc = window.document;
    doc.getElementById("creatorDirectoryTab").click();
    doc.querySelectorAll("#creatorListSummaryBody .creator-workflow-status")[3].click();
    await new Promise(resolve => setImmediate(resolve));
    doc.querySelector("[data-ad-rights-rate]").value = "100";
    doc.querySelector("[data-ad-rights-months]").value = "12";
    doc.querySelector("[data-ad-rights-months]").dispatchEvent(new window.Event("input", { bubbles: true }));
    doc.getElementById("addCreatorAdRightsBtn").click();
    const rows = doc.querySelectorAll("[data-ad-rights-row]");
    assert.equal(rows.length, 2);
    assert.equal(rows[0].querySelector("label").textContent, "Rate");
    assert.equal(rows[1].querySelector("label").textContent, "Rate");
    rows[1].querySelector("[data-ad-rights-rate]").value = "250.50";
    rows[1].querySelector("[data-ad-rights-months]").value = "2";
    rows[1].querySelector("[data-ad-rights-months]").dispatchEvent(new window.Event("input", { bubbles: true }));
    assert.equal(rows[1].querySelector("[data-ad-rights-total]").value, "501");
    attachPaymentAdRightsInvoice(window, rows[0], "video-rights.invoice");
    attachPaymentAdRightsInvoice(window, rows[1], "monthly-rights.anything");
    assert.equal(rows[0].querySelector("[data-ad-rights-invoice]").getAttribute("accept"), null);
    assert.match(rows[1].querySelector("[data-ad-rights-invoice-name]").textContent, /monthly-rights\.anything/);
    doc.getElementById("creatorPaymentForm").dispatchEvent(new window.Event("submit", { bubbles: true, cancelable: true }));
    await new Promise(resolve => setImmediate(resolve));
    const saveCall = calls.find(call => call.url.endsWith("/payment"));
    assert.ok(saveCall);
    assert.deepEqual(JSON.parse(saveCall.options.body.get("ad_rights_entries")).map(({rate, months}) => ({rate, months})), [
      { rate: "100", months: "12" }, { rate: "250.50", months: "2" }
    ]);
    assert.equal(saveCall.options.body.get("ad_rights_invoice_version"), "1");
    doc.querySelectorAll("#creatorListSummaryBody .creator-workflow-status")[3].click();
    await new Promise(resolve => setImmediate(resolve));
    const reloadedRows = doc.querySelectorAll("[data-ad-rights-row]");
    assert.equal(reloadedRows.length, 2);
    assert.equal(reloadedRows[1].querySelector("[data-ad-rights-rate]").value, "250.50");
    assert.equal(reloadedRows[1].querySelector("[data-ad-rights-months]").value, "2");
    assert.equal(reloadedRows[1].querySelector("[data-ad-rights-total]").value, "501");
  } finally { close(); }
});

test("Payment AD Rights supports editing, clearing, repeated saves, and existing blank records", async () => {
  const creator = savedExecutionCreator({ payment_ad_rights: "100*12=1200" });
  const { window, calls, close } = await openPage({
    initialCreators: [creator],
    paymentSaveResults: [
      { payment_ad_rights: "125*3=375" },
      { payment_ad_rights: null },
      { payment_ad_rights: "200*2=400" }
    ]
  });
  try {
    const doc = window.document;
    const openPayment = async () => {
      doc.getElementById("creatorDirectoryTab").click();
      doc.querySelectorAll("#creatorListSummaryBody .creator-workflow-status")[3].click();
    await new Promise(resolve => setImmediate(resolve));
      await new Promise(resolve => setImmediate(resolve));
    };
    const savePayment = async (rate, months) => {
      const rateInput = doc.querySelector("[data-ad-rights-rate]");
      const monthsInput = doc.querySelector("[data-ad-rights-months]");
      rateInput.value = rate;
      monthsInput.value = months;
      monthsInput.dispatchEvent(new window.Event("input", { bubbles: true }));
      if (rate || months) attachPaymentAdRightsInvoice(window, doc.querySelector("[data-ad-rights-row]"), `ad-rights-${rate || "blank"}.bin`);
      doc.getElementById("creatorPaymentForm").dispatchEvent(new window.Event("submit", { bubbles: true, cancelable: true }));
      await new Promise(resolve => setImmediate(resolve));
      await new Promise(resolve => setImmediate(resolve));
    };

    await openPayment();
    assert.deepEqual([doc.querySelector("[data-ad-rights-rate]").value, doc.querySelector("[data-ad-rights-months]").value, doc.querySelector("[data-ad-rights-total]").value], ["100", "12", "1200"]);
    await savePayment("125", "3");
    await openPayment();
    assert.deepEqual([doc.querySelector("[data-ad-rights-rate]").value, doc.querySelector("[data-ad-rights-months]").value, doc.querySelector("[data-ad-rights-total]").value], ["125", "3", "375"]);
    await savePayment("", "");
    await openPayment();
    assert.deepEqual([doc.querySelector("[data-ad-rights-rate]").value, doc.querySelector("[data-ad-rights-months]").value, doc.querySelector("[data-ad-rights-total]").value], ["", "", ""]);
    await savePayment("200", "2");
    assert.equal(calls.filter(call => call.url.endsWith("/payment")).length, 3);
    assert.deepEqual(calls.filter(call => call.url.endsWith("/payment")).map(call => [JSON.parse(call.options.body.get("ad_rights_entries"))[0]?.rate || "", JSON.parse(call.options.body.get("ad_rights_entries"))[0]?.months || ""]), [["125", "3"], ["", ""], ["200", "2"]]);
  } finally { close(); }
});

test("Payment AD Rights rejects incomplete and overflowing input without saving, while existing blanks remain blank", async () => {
  const { window, calls, close } = await openPage({ initialCreators: [savedExecutionCreator()] });
  try {
    const doc = window.document;
    doc.getElementById("creatorDirectoryTab").click();
    doc.querySelectorAll("#creatorListSummaryBody .creator-workflow-status")[3].click();
    await new Promise(resolve => setImmediate(resolve));
    await new Promise(resolve => setImmediate(resolve));
    const form = doc.getElementById("creatorPaymentForm");
    const rate = doc.querySelector("[data-ad-rights-rate]");
    const months = doc.querySelector("[data-ad-rights-months]");
    assert.deepEqual([rate.value, months.value, doc.querySelector("[data-ad-rights-total]").value], ["", "", ""]);
    rate.value = "100";
    months.value = "";
    months.dispatchEvent(new window.Event("input", { bubbles: true }));
    form.dispatchEvent(new window.Event("submit", { bubbles: true, cancelable: true }));
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(calls.some(call => call.url.endsWith("/payment")), false);
    assert.match(months.validationMessage, /positive whole number|together/i);
    rate.value = "10000000000";
    months.value = "1";
    rate.dispatchEvent(new window.Event("input", { bubbles: true }));
    form.dispatchEvent(new window.Event("submit", { bubbles: true, cancelable: true }));
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(calls.some(call => call.url.endsWith("/payment")), false);
    assert.match(rate.validationMessage, /non-negative rate|decimal/i);
  } finally { close(); }
});

test.skip("Payment AD Rights saves the optional pair, restores it and includes the extra once in Execution totals", async () => {
  const creator = savedExecutionCreator();
  const originalQuote = JSON.stringify(creator.first_quote);
  const { window, calls, close } = await openPage({
    initialCreators: [creator], paymentAdRightsReady: true,
    paymentSaveResults: [{ payment_ad_rights_rate: "200.10", payment_ad_rights_months: 2, payment_ad_rights_total: "400.20", execution_total_cost: "1475.20", execution_remaining: "1300.20" }]
  });
  try {
    const doc = window.document;
    doc.getElementById("creatorDirectoryTab").click();
    doc.querySelectorAll("#creatorListSummaryBody .creator-workflow-status")[3].click();
    await new Promise(resolve => setImmediate(resolve));
    const section = doc.getElementById("creatorPaymentAdRightsSection");
    const rate = doc.querySelector("[data-ad-rights-rate]");
    const months = doc.querySelector("[data-ad-rights-months]");
    assert.equal(section.closest("form").id, "creatorPaymentForm");
    assert.equal(section.hidden, false);
    assert.equal(section.querySelector("h3").textContent, "AD Rights Rate");
    assert.equal(doc.querySelector("[data-ad-rights-total]").readOnly, true);
    assert.equal(rate.required, false);
    assert.equal(months.required, false);
    assert.equal(doc.querySelector("[data-ad-rights-total]").value, "0.00");
    assert.equal(doc.getElementById("creatorUnpaidAmount").value, "900.00");
    rate.value = "200.10";
    months.value = "2";
    months.dispatchEvent(new window.Event("input", { bubbles: true }));
    assert.equal(doc.querySelector("[data-ad-rights-total]").value, "400.20");
    assert.equal(doc.getElementById("creatorUnpaidAmount").value, "1300.20");
    assert.equal(doc.getElementById("creatorPaymentQuotation").value, "1000.00");
    assert.equal(doc.getElementById("creatorPaymentTerms").value, "10% Advance Given");
    doc.getElementById("creatorPaymentForm").dispatchEvent(new window.Event("submit", { bubbles: true, cancelable: true }));
    await new Promise(resolve => setImmediate(resolve));
    const paymentCall = calls.find(call => call.url.endsWith("/payment"));
    assert.ok(paymentCall);
    assert.equal(paymentCall.options.body.get("ad_rights_rate"), "200.10");
    assert.equal(paymentCall.options.body.get("ad_rights_months"), "2");
    assert.equal(paymentCall.options.body.has("ad_rights_total"), false);
    doc.querySelectorAll("#creatorListSummaryBody .creator-workflow-status")[3].click();
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(rate.value, "200.10");
    assert.equal(months.value, "2");
    assert.equal(doc.getElementById("creatorUnpaidAmount").value, "1300.20");
    doc.getElementById("paymentPrevBtn").click();
    assert.equal(doc.getElementById("paymentAdRightsCost").readOnly, true);
    assert.equal(doc.getElementById("paymentAdRightsCost").value, "400.20");
    assert.equal(doc.getElementById("paymentTotalCost").value, "1475.20");
    assert.equal(doc.getElementById("paymentRemainingAmount").value, "1300.20");
    assert.equal(doc.getElementById("paymentCreatorCost").value, "1000.00");
    assert.equal(creator.accepted_quotation_price, "1000.00");
    assert.equal(JSON.stringify(creator.first_quote), originalQuote);
    assert.equal(creator.ad_rights_total, "500.00");
    await new Promise(resolve => setImmediate(resolve));
  } finally { close(); }
});

test.skip("Payment AD Rights survives Execution edits and reloads, and clearing both fields removes only the extra", async () => {
  const creator = savedExecutionCreator({ payment_ad_rights_rate: "100.25", payment_ad_rights_months: 3,
    payment_ad_rights_total: "300.75", execution_total_cost: "1375.75", execution_remaining: "1200.75" });
  const { window, calls, close } = await openPage({
    initialCreators: [creator], paymentAdRightsReady: true,
    executionSaveResults: [{ execution_delivery_cost: "35.00", execution_advance: "200.00", execution_total_cost: "1385.75", execution_remaining: "1100.75" }],
    paymentSaveResults: [{ payment_ad_rights_rate: null, payment_ad_rights_months: null, payment_ad_rights_total: "0.00", execution_total_cost: "1085.00", execution_remaining: "800.00" }]
  });
  try {
    const doc = window.document;
    doc.getElementById("creatorDirectoryTab").click();
    doc.querySelectorAll("#creatorListSummaryBody .creator-workflow-status")[3].click();
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(doc.querySelector("[data-ad-rights-rate]").value, "100.25");
    assert.equal(doc.querySelector("[data-ad-rights-months]").value, "3");
    assert.equal(doc.querySelector("[data-ad-rights-total]").value, "300.75");
    assert.equal(doc.getElementById("creatorUnpaidAmount").value, "1200.75");
    doc.getElementById("paymentPrevBtn").click();
    await new Promise(resolve => setImmediate(resolve));
    doc.getElementById("paymentAdvanceAmount").value = "1100";
    doc.getElementById("paymentForm").dispatchEvent(new window.Event("submit", { bubbles: true, cancelable: true }));
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(calls.some(call => call.url.endsWith("/execution")), false);
    assert.match(doc.getElementById("paymentFormError").textContent, /less than.*accepted quotation/);
    doc.getElementById("paymentDeliveryCost").value = "35";
    doc.getElementById("paymentAdvanceAmount").value = "200";
    doc.getElementById("paymentAdvanceAmount").dispatchEvent(new window.Event("input", { bubbles: true }));
    assert.equal(doc.getElementById("paymentTotalCost").value, "1385.75");
    assert.equal(doc.getElementById("paymentRemainingAmount").value, "1100.75");
    doc.getElementById("paymentForm").dispatchEvent(new window.Event("submit", { bubbles: true, cancelable: true }));
    await new Promise(resolve => setImmediate(resolve));
    const executionCall = calls.find(call => call.url.endsWith("/execution"));
    assert.ok(executionCall);
    assert.equal(executionCall.options.body.get("advance"), "200");
    assert.equal(executionCall.options.body.has("ad_rights_rate"), false);
    doc.getElementById("executionNextBtn").click();
    assert.equal(doc.getElementById("creatorUnpaidAmount").value, "1100.75");
    assert.equal(doc.getElementById("creatorPaymentTerms").value, "20% Advance Given");
    doc.querySelector("[data-ad-rights-rate]").value = "";
    doc.querySelector("[data-ad-rights-months]").value = "";
    doc.querySelector("[data-ad-rights-months]").dispatchEvent(new window.Event("input", { bubbles: true }));
    assert.equal(doc.querySelector("[data-ad-rights-total]").value, "0.00");
    assert.equal(doc.getElementById("creatorUnpaidAmount").value, "800.00");
    doc.getElementById("creatorPaymentForm").dispatchEvent(new window.Event("submit", { bubbles: true, cancelable: true }));
    await new Promise(resolve => setImmediate(resolve));
    const paymentCall = calls.find(call => call.url.endsWith("/payment"));
    assert.ok(paymentCall);
    assert.equal(paymentCall.options.body.get("ad_rights_rate"), "");
    assert.equal(paymentCall.options.body.get("ad_rights_months"), "");
    doc.querySelectorAll("#creatorListSummaryBody .creator-workflow-status")[2].click();
    assert.equal(doc.getElementById("paymentAdRightsCost").value, "0.00");
    assert.equal(doc.getElementById("paymentTotalCost").value, "1085.00");
    assert.equal(doc.getElementById("paymentRemainingAmount").value, "800.00");
  } finally { close(); }
  const reloaded = await openPage({ initialCreators: [creator], paymentAdRightsReady: true });
  try {
    const doc = reloaded.window.document;
    doc.getElementById("creatorDirectoryTab").click();
    doc.querySelectorAll("#creatorListSummaryBody .creator-workflow-status")[3].click();
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(doc.querySelector("[data-ad-rights-rate]").value, "");
    assert.equal(doc.querySelector("[data-ad-rights-months]").value, "");
    assert.equal(doc.getElementById("creatorUnpaidAmount").value, "800.00");
    assert.equal(doc.getElementById("creatorPaymentQuotation").value, "1000.00");
  } finally { reloaded.close(); }
});

test.skip("Payment AD Rights rejects incomplete or invalid pairs and accepts zero rate with the maximum whole months", async () => {
  const { window, calls, close } = await openPage({ initialCreators: [savedExecutionCreator()], paymentAdRightsReady: true });
  try {
    const doc = window.document;
    doc.getElementById("creatorDirectoryTab").click();
    doc.querySelectorAll("#creatorListSummaryBody .creator-workflow-status")[3].click();
    await new Promise(resolve => setImmediate(resolve));
    const rate = doc.querySelector("[data-ad-rights-rate]");
    const months = doc.querySelector("[data-ad-rights-months]");
    const form = doc.getElementById("creatorPaymentForm");
    // Even a caller bypassing native validity must not send an invalid pair.
    form.reportValidity = () => true;
    for (const [rateValue, monthsValue] of [["25", ""], ["", "2"], ["-1", "2"], ["1.001", "2"], ["1", "0"], ["1", "1.5"], ["1", "2147483648"], ["1e2", "2"], ["9999999999.99", "2"]]) {
      rate.value = rateValue;
      months.value = monthsValue;
      form.dispatchEvent(new window.Event("submit", { bubbles: true, cancelable: true }));
      await new Promise(resolve => setImmediate(resolve));
      assert.equal(calls.some(call => call.url.endsWith("/payment")), false, `${rateValue}/${monthsValue} must not save`);
      assert.equal(rate.checkValidity() && months.checkValidity(), false);
    }
    rate.value = "0.29";
    months.value = "3";
    months.dispatchEvent(new window.Event("input", { bubbles: true }));
    assert.equal(doc.querySelector("[data-ad-rights-total]").value, "0.87");
    assert.equal(doc.getElementById("creatorUnpaidAmount").value, "900.87");
    rate.value = "0";
    months.value = "2147483647";
    months.dispatchEvent(new window.Event("input", { bubbles: true }));
    assert.equal(rate.checkValidity(), true);
    assert.equal(months.checkValidity(), true);
    assert.equal(doc.querySelector("[data-ad-rights-total]").value, "0.00");
    form.dispatchEvent(new window.Event("submit", { bubbles: true, cancelable: true }));
    await new Promise(resolve => setImmediate(resolve));
    const saveCall = calls.find(call => call.url.endsWith("/payment"));
    assert.ok(saveCall);
    assert.equal(saveCall.options.body.get("ad_rights_rate"), "0");
    assert.equal(saveCall.options.body.get("ad_rights_months"), "2147483647");
  } finally { close(); }
});

test.skip("Payment AD Rights capability absent or unavailable preserves the existing Payment save", async t => {
  for (const ready of [false, null]) await t.test(ready === null ? "endpoint unavailable" : "schema not ready", async () => {
    const { window, calls, close } = await openPage({ initialCreators: [savedExecutionCreator()], paymentAdRightsReady: ready });
    try {
      const doc = window.document;
      doc.getElementById("creatorDirectoryTab").click();
      doc.querySelectorAll("#creatorListSummaryBody .creator-workflow-status")[3].click();
    await new Promise(resolve => setImmediate(resolve));
      assert.equal(doc.getElementById("creatorPaymentAdRightsSection").hidden, true);
      assert.equal(doc.querySelector("[data-ad-rights-rate]").disabled, true);
      assert.equal(doc.querySelector("[data-ad-rights-months]").disabled, true);
      doc.getElementById("creatorPaymentForm").dispatchEvent(new window.Event("submit", { bubbles: true, cancelable: true }));
      await new Promise(resolve => setImmediate(resolve));
      const saveCall = calls.find(call => call.url.endsWith("/payment"));
      assert.ok(saveCall);
      assert.equal(saveCall.options.body.has("ad_rights_rate"), false);
      assert.equal(saveCall.options.body.has("ad_rights_months"), false);
      assert.equal(doc.getElementById("creatorPaymentDialog").open, false);
    } finally { close(); }
  });
});

test.skip("Payment AD Rights late capability response reveals saved inputs without clearing the charge", async () => {
  let resolveAvailability;
  const availability = new Promise(resolve => { resolveAvailability = resolve; });
  const { window, calls, close } = await openPage({
    initialCreators: [savedExecutionCreator({ payment_ad_rights_rate: "100.25", payment_ad_rights_months: 3, payment_ad_rights_total: "300.75", execution_remaining: "1200.75" })],
    paymentAdRightsReady: availability
  });
  try {
    const doc = window.document;
    assert.ok(calls.some(call => call.url === "/api/influencers/payment-ad-rights/availability"));
    doc.getElementById("creatorDirectoryTab").click();
    doc.querySelectorAll("#creatorListSummaryBody .creator-workflow-status")[3].click();
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(doc.getElementById("creatorPaymentAdRightsSection").hidden, true);
    assert.equal(doc.getElementById("creatorUnpaidAmount").value, "1200.75");
    resolveAvailability(true);
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(doc.getElementById("creatorPaymentAdRightsSection").hidden, false);
    assert.equal(doc.querySelector("[data-ad-rights-rate]").disabled, false);
    assert.equal(doc.querySelector("[data-ad-rights-rate]").value, "100.25");
    assert.equal(doc.querySelector("[data-ad-rights-months]").value, "3");
    assert.equal(doc.querySelector("[data-ad-rights-total]").value, "300.75");
    assert.equal(doc.getElementById("creatorUnpaidAmount").value, "1200.75");
  } finally { resolveAvailability(false); close(); }
});

test("Saved Execution remains editable with optional fields available for later completion", async () => {
  const { window, close } = await openPage({ initialCreators: [{
    id: "00000000-0000-4000-8000-000000000002",
    name: "Aanya",
    instagram_username: "aanya",
    followers_count: "1500",
    quotation: "10000.00",
    approach_completed: true,
    negotiation_completed: true,
    negotiation_decision: "founder_confirmed",
    negotiation_next_action: "execution",
    accepted_quotation_price: "4500.00",
    founder_confirmed_at: "2026-10-29T14:00:00.000Z",
    execution_saved_at: "2026-10-29T15:00:00.000Z",
    execution_contract_path: "creator-execution-contracts/signed-contract.pdf",
    execution_contract_file_name: "signed-contract.pdf",
    execution_products: [{ component_name: "Sample Product", quantity: 3 }],
    execution_tracking_link: "https://tracking.example.com/order/123",
    execution_dispatch_date: "2026-10-29",
    execution_product_reached_date: "2026-10-31",
    execution_link: "https://instagram.com/reel/123",
    execution_date: "2026-11-01",
    execution_product_cost: "100.00",
    execution_creator_cost: "9999.00",
    execution_delivery_cost: "50.00",
    execution_total_cost: "4650.00",
    execution_advance: "1000.00",
    execution_remaining: "3500.00"
  }] });
  try {
    const doc = window.document;
    doc.getElementById("creatorDirectoryTab").click();
    [...doc.querySelectorAll("#creatorListSummaryBody .creator-workflow-status")][2].click();
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(doc.getElementById("paymentTrackingLink").value, "https://tracking.example.com/order/123");
    assert.equal(doc.getElementById("paymentDispatchDate").value, "2026-10-29");
    assert.equal(doc.getElementById("paymentProductReachedDate").value, "2026-10-31");
    assert.equal(doc.getElementById("paymentExecutionLink").value, "https://instagram.com/reel/123");
    assert.equal(doc.getElementById("paymentExecutionDate").value, "2026-11-01");
    assert.equal(doc.getElementById("paymentCreatorCost").value, "4500.00");
    assert.equal(doc.getElementById("paymentTotalCost").value, "4650.00");
    assert.equal(doc.getElementById("paymentRemainingAmount").value, "3500.00");
    assert.match(doc.getElementById("paymentContractSavedName").textContent, /signed-contract\.pdf/);
    assert.equal(doc.getElementById("paymentContractUpload").required, false);
    assert.equal(doc.getElementById("paymentProductReachedDate").required, false);
    assert.equal(doc.getElementById("paymentExecutionLink").required, false);
    assert.equal(doc.getElementById("paymentExecutionDate").required, false);
    assert.equal(doc.getElementById("paymentTrackingLink").required, false);
    assert.equal(doc.getElementById("paymentDeliveryCost").required, false);
    assert.equal(doc.getElementById("paymentContractDate").required, false);
    assert.equal(doc.getElementById("creatorUnpaidDate").required, false);
    assert.equal(doc.getElementById("paymentContractUpload").disabled, false);
    assert.equal(doc.querySelector("#paymentProductRows .payment-product-select").disabled, false);
    assert.equal(doc.querySelector("#paymentProductRows .payment-product-quantity").disabled, false);
    assert.equal(doc.getElementById("addPaymentProductBtn").hidden, false);
    assert.equal(doc.getElementById("savePaymentBtn").hidden, false);
  } finally { close(); }
});

test("Social and Performance use the same three-tab partnership table", async () => {
  const { window, close } = await openPage({
    initialCreators: [{ id: "00000000-0000-4000-8000-000000000002", name: "Aanya", instagram_username: "aanya", followers_count: "1500" }]
  });
  try {
    const doc = window.document;
    const tabs = [...doc.querySelectorAll("#teamPartnershipTabs [data-team-partnership-tab]")];
    assert.deepEqual(tabs.map(tab => tab.textContent.replace(/\d+$/, "").trim()), ["Accepted", "Negotiate (Pending)", "Status(Creators)"]);
    assert.equal(doc.getElementById("socialTeamDashboardView").contains(doc.getElementById("teamNegotiations")), true);

    doc.querySelector('[data-team-dashboard-tab="marketing"]').click();
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(doc.getElementById("marketingTeamDashboardView").contains(doc.getElementById("teamNegotiations")), true);
    assert.equal(doc.getElementById("socialTeamDashboardView").contains(doc.getElementById("teamNegotiations")), false);
    assert.equal(doc.querySelectorAll("#teamPartnershipTabs [data-team-partnership-tab]").length, 3);
  } finally { close(); }
});

test("Founder Status(Creators) shows compact metrics and expands creator price history", async () => {
  const creator = { id: "00000000-0000-4000-8000-000000000002", name: "Aanya", instagram_username: "aanya", followers_count: "1500" };
  const { window, close } = await openPage({
    founderDashboardAccess: true,
    initialCreators: [creator],
    followups: [{
      id: "00000000-0000-4000-8000-000000000003",
      influencer_id: creator.id,
      topic_discussed: "Launch",
      quoted_price: "15000.00",
      price_history: [
        { party: "Creator", amount: "15000.00", at: "2026-10-27T00:00:00.000Z" },
        { party: "Founder", amount: "12000.00", at: "2026-10-28T00:00:00.000Z" }
      ],
      final_price: "12000.00",
      finalized_at: "2026-10-29T00:00:00.000Z",
      status: "completed"
    }]
  });
  try {
    const doc = window.document;
    doc.getElementById("partnershipDashboardTab").click();
    await new Promise(resolve => setImmediate(resolve));
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(doc.querySelector('[data-partnership-tab="list"] span').textContent, "Status(Creators)");
    assert.equal(doc.querySelectorAll(".partnership-metric").length, 3);
    assert.match(doc.getElementById("partnershipCreatorSpend").textContent, /Not fully tracked/);
    assert.match(doc.getElementById("partnershipCreatorRunningAds").textContent, /Not fully tracked/);
    for (const tabName of ["accepted", "negotiating", "list"]) {
      doc.querySelector(`[data-partnership-tab="${tabName}"]`).click();
      assert.match(doc.getElementById("partnershipHeaderRow").textContent, /Team/);
    }

    const info = doc.querySelector(".creator-table-info");
    assert.ok(info);
    assert.equal(info.getAttribute("aria-expanded"), "false");
    info.click();
    await new Promise(resolve => setImmediate(resolve));
    await new Promise(resolve => setImmediate(resolve));
    const detail = doc.getElementById(`creator-price-history-${creator.id}`);
    assert.ok(detail);
    assert.match(detail.textContent, /Price history/);
    assert.match(detail.textContent, /Creator/);
    assert.match(detail.textContent, /Founder/);
    assert.match(detail.textContent, /Final price/);
    assert.match(detail.textContent, /Follow-ups/);
    assert.doesNotMatch(detail.textContent, /City/);
    assert.doesNotMatch(detail.textContent, /Decision updated/);
    assert.equal(doc.querySelector(".creator-table-info").getAttribute("aria-expanded"), "true");
    doc.querySelector(".creator-table-info").click();
    assert.equal(doc.querySelector(".creator-table-info").getAttribute("aria-expanded"), "true");
    assert.ok(doc.getElementById(`creator-price-history-${creator.id}`));
    doc.body.click();
    assert.equal(doc.querySelector(".creator-table-info").getAttribute("aria-expanded"), "false");
    assert.equal(doc.getElementById(`creator-price-history-${creator.id}`), null);
  } finally { close(); }
});

test("non-admin users cannot open the Instagram Founders Dashboard", async () => {
  const { window, close } = await openPage({ userRole: "NON_ADMIN", founderDashboardAccess: true });
  try {
    const doc = window.document;
    assert.equal(doc.getElementById("partnershipDashboardTab").hidden, true);
    assert.equal(doc.getElementById("creatorPartnershipView").hidden, true);
    doc.getElementById("partnershipDashboardTab").click();
    assert.equal(doc.getElementById("creatorPartnershipView").hidden, true);
  } finally { close(); }
});

test("Instagram Creator Access users see but cannot use Founder Approval", async () => {
  const { window, close } = await openPage({ userRole: "NON_ADMIN", canSaveCreators: true });
  try {
    const doc = window.document;
    const founderApproval = doc.getElementById("ongoingDealsBtn");
    const acceptedDeals = doc.getElementById("acceptedDealsBtn");
    assert.equal(founderApproval.hidden, true);
    assert.equal(founderApproval.disabled, true);
    assert.equal(founderApproval.getAttribute("aria-disabled"), "true");
    assert.match(founderApproval.title, /only be used by the Founder/);
    assert.equal(doc.getElementById("ongoingDealsPanel").hidden, true);
    assert.equal(acceptedDeals.hidden, false);
    assert.equal(acceptedDeals.disabled, false);
    acceptedDeals.click();
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(doc.getElementById("acceptedDealsPanel").hidden, false);
    founderApproval.click();
    assert.equal(doc.getElementById("ongoingDealsPanel").hidden, true);
  } finally { close(); }
});

test("Team Dashboard shows founder offers and can send a creator counter-offer", async () => {
  const creator = { id: "00000000-0000-4000-8000-000000000002", name: "Aanya", instagram_username: "aanya", followers_count: "1500", quotation_status: "negotiating" };
  const { window, calls, close } = await openPage({
    initialCreators: [creator],
    teamNegotiationsReady: true,
    teamNegotiations: [{
      id: "00000000-0000-4000-8000-000000000003",
      influencer_id: creator.id,
      topic_discussed: "Initial call",
      quoted_price: "15000.00",
      founder_price: "12000.00",
      next_followup_at: "2026-10-28T00:00:00.000Z",
      price_history: [{ party: "Creator", amount: "15000", at: "2026-10-27T00:00:00.000Z" }, { party: "Founder", amount: "12000", at: "2026-10-28T00:00:00.000Z" }],
      creator
    }]
  });
  try {
    const doc = window.document;
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(doc.getElementById("teamNegotiations").hidden, false);
    doc.querySelector('[data-team-partnership-tab="negotiating"]').click();
    assert.match(doc.getElementById("teamNegotiationsBody").textContent, /₹12,000/);
    assert.match(doc.getElementById("teamNegotiationsBody").textContent, /Initial call/);
    assert.equal(doc.querySelectorAll(".team-negotiation-table input").length, 1);
    assert.equal(doc.querySelector(".team-negotiation-table thead").textContent.includes("Quoted Price"), true);
    const counter = doc.querySelector(".team-quoted-price-input");
    counter.value = "14000";
    [...doc.querySelectorAll(".team-negotiation-actions button")].find(button => button.textContent === "Negotiate").click();
    await new Promise(resolve => setImmediate(resolve));
    const call = calls.find(item => item.url.includes("/team-response") && item.options?.method === "PATCH");
    assert.ok(call);
    assert.deepEqual(JSON.parse(call.options.body), { action: "negotiate", creator_price: "14000" });
  } finally { close(); }
});

test("review validates required inputs, previews only in memory and never sends a write", async () => {
  const { window, calls, close } = await openPage();
  try {
    const doc = window.document;
    doc.getElementById("addCreatorBtn").click();
    assert.equal(doc.getElementById("creatorForm").checkValidity(), false);
    doc.getElementById("name").value = "Jules Creator";
    doc.getElementById("instagramProfileUrl").value = "https://www.instagram.com/jules/";
    fillRequiredCreatorFields(doc, "safe_handle");
    doc.getElementById("followersCount").value = "1500";
    doc.getElementById("previouslyWorked").value = "false";
    assert.equal(doc.getElementById("creatorForm").checkValidity(), true);
    doc.getElementById("reviewCreatorBtn").click();
    assert.match(doc.getElementById("creatorPreview").textContent, /Jules Creator/);
    assert.match(doc.getElementById("creatorPreview").textContent, /1,500/);
    assert.ok(calls.every(call => !call.options || !call.options.method || call.options.method === "GET"));
  } finally { close(); }
});

test("creator preview preserves follower counts beyond JavaScript's safe integer range", async () => {
  const { window, close } = await openPage();
  try {
    const doc = window.document;
    doc.getElementById("addCreatorBtn").click();
    doc.getElementById("name").value = "Jules Creator";
    doc.getElementById("instagramProfileUrl").value = "https://www.instagram.com/jules/";
    fillRequiredCreatorFields(doc, "aanya");
    doc.getElementById("followersCount").value = "9007199254740993";
    doc.getElementById("previouslyWorked").value = "false";
    doc.getElementById("reviewCreatorBtn").click();
    assert.match(doc.getElementById("creatorPreview").textContent, new RegExp(BigInt("9007199254740993").toLocaleString("en-IN")));
  } finally { close(); }
});

test("preview renders user text without treating it as HTML", async () => {
  const { window, close } = await openPage();
  try {
    const doc = window.document;
    doc.getElementById("addCreatorBtn").click();
    doc.getElementById("name").value = '<img src=x onerror=alert(1)>';
    doc.getElementById("instagramProfileUrl").value = "https://www.instagram.com/safe_handle/";
    fillRequiredCreatorFields(doc);
    doc.getElementById("followersCount").value = "10";
    doc.getElementById("previouslyWorked").value = "true";
    doc.getElementById("reviewCreatorBtn").click();
    assert.match(doc.getElementById("creatorPreview").textContent, /<img src=x/);
    assert.equal(doc.querySelector("#creatorPreview img"), null);
  } finally { close(); }
});

test("Save Creator sends the reusable profile and then reloads the profile list", async () => {
  const { window, calls, close } = await openPage();
  try {
    const doc = window.document;
    doc.getElementById("addCreatorBtn").click();
    doc.getElementById("name").value = " Aanya ";
    doc.getElementById("instagramProfileUrl").value = "https://www.instagram.com/Aanya/";
    fillRequiredCreatorFields(doc, "aanya");
    doc.getElementById("followersCount").value = "9007199254740993";
    doc.getElementById("previouslyWorked").value = "false";
    doc.getElementById("saveCreatorBtn").click();
    await new Promise(resolve => setImmediate(resolve));
    const write = calls.find(call => call.url === "/api/creator-profiles" && call.options?.method === "POST");
    assert.ok(write, "Save button must send a POST to the profile API");
    const body = JSON.parse(write.options.body);
    assert.equal(body.instagram_username, "aanya");
    assert.equal(body.followers_count, "9007199254740993");
    assert.equal(doc.getElementById("creatorDialog").hidden, true);
    assert.match(doc.getElementById("creatorProfilesListBody").textContent, /Aanya/);
  } finally { close(); }
});

test("a failed save retains the draft and shows the server error without a saved card", async () => {
  const { window, calls, close } = await openPage({ saveFails: true });
  try {
    const doc = window.document;
    doc.getElementById("addCreatorBtn").click();
    doc.getElementById("name").value = "Aanya";
    doc.getElementById("instagramProfileUrl").value = "https://www.instagram.com/aanya/";
    fillRequiredCreatorFields(doc, "aanya");
    doc.getElementById("followersCount").value = "100";
    doc.getElementById("previouslyWorked").value = "false";
    doc.getElementById("saveCreatorBtn").click();
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(doc.getElementById("creatorDialog").hidden, false);
    assert.equal(doc.getElementById("name").value, "Aanya");
    assert.match(doc.getElementById("creatorError").textContent, /storage is not ready/);
    assert.equal(doc.getElementById("creatorProfilesListBody").textContent.includes("Aanya"), false);
    assert.equal(calls.filter(call => call.options?.method === "POST").length, 1);
  } finally { close(); }
});

test("creator list no longer exposes follow-up add or history actions", async () => {
  const { window, close } = await openPage({ initialCreators: [{ id: "00000000-0000-4000-8000-000000000002", name: "Aanya", instagram_username: "aanya", followers_count: "1500" }] });
  try {
    const doc = window.document;
    assert.match(doc.getElementById("creatorList").textContent, /Aanya/);
    assert.equal(doc.querySelector('[data-action="add-followup"]'), null);
    assert.equal(doc.querySelector('[data-action="toggle-followups"]'), null);
  } finally { close(); }
});

test.skip("pending and completed follow-ups show red and green shades without requiring dates", async () => {
  const creator = { id: "00000000-0000-4000-8000-000000000002", name: "Aanya", instagram_username: "aanya", followers_count: "1500" };
  const { window, close } = await openPage({
    initialCreators: [creator],
    followups: [
      { topic_discussed: "Initial call", quoted_price: "15000.00", status: "pending", next_followup_at: null },
      { topic_discussed: "Agreed terms", status: "completed", contacted_at: null }
    ]
  });
  try {
    const doc = window.document;
    doc.querySelector(".creator-card-actions button").click();
    await new Promise(resolve => setImmediate(resolve));
    const entries = [...doc.querySelectorAll(".creator-history-item")];
    assert.equal(entries.length, 2);
    assert.equal(entries[0].querySelectorAll(".creator-history-content").length, 1);
    assert.match(entries[0].textContent, /Quoted price: ₹15,000/);
    assert.doesNotMatch(entries[0].textContent, /\.00/);
    assert.equal(entries[0].querySelector(".creator-followup-status").textContent, "Status: Pending");
    assert.equal(entries[1].querySelector(".creator-followup-status").textContent, "Status: Completed");
    assert.equal(window.getComputedStyle(entries[0]).backgroundColor, "rgb(255, 241, 242)");
    assert.equal(window.getComputedStyle(entries[1]).backgroundColor, "rgb(236, 253, 243)");
    const toggle = doc.querySelector('[data-action="toggle-followups"]');
    assert.equal(toggle.textContent, "Hide history");
    assert.equal(toggle.getAttribute("aria-expanded"), "true");
    toggle.click();
    assert.equal(doc.querySelector(".creator-history").hidden, true);
    assert.equal(toggle.textContent, "View history");
    assert.equal(toggle.getAttribute("aria-expanded"), "false");
  } finally { close(); }
});

test("creator list does not load follow-up history actions", async () => {
  const creator = { id: "00000000-0000-4000-8000-000000000002", name: "Aanya", instagram_username: "aanya", followers_count: "1500" };
  const { window, close } = await openPage({
    initialCreators: [creator],
    followups: [{ topic_discussed: "Initial call", status: "pending" }]
  });
  try {
    const doc = window.document;
    assert.equal(doc.querySelector('[data-action="toggle-followups"]'), null);
    assert.equal(doc.querySelector('[data-action="add-followup"]'), null);
    assert.equal(doc.querySelector(".creator-history-item"), null);
  } finally { close(); }
});

test("unauthenticated page requests, including static-file aliases, go to login", async () => {
  // Fake credentials ensure this test never contacts Supabase.
  process.env.SUPABASE_URL = "http://127.0.0.1:1";
  process.env.SUPABASE_SERVICE_ROLE_KEY = "test-only-not-a-real-key";
  process.env.JWT_SECRET = "test-only-not-a-real-secret";
  const app = require("../server");
  const server = http.createServer(app);
  await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
  try {
    for (const route of [
      "/influencer-followup.html", "/INFLUENCER-FOLLOWUP.HTML", "/%69nfluencer-followup.html"
    ]) {
      const response = await fetch(`http://127.0.0.1:${server.address().port}${route}`, { redirect: "manual" });
      assert.equal(response.status, 302, route);
      assert.equal(response.headers.get("location"), "/login.html", route);
    }
  } finally {
    await new Promise(resolve => server.close(resolve));
  }
});

const paymentTick = () => new Promise(resolve => setImmediate(resolve));
function submitPayment(window) {
  window.document.getElementById("creatorPaymentForm").dispatchEvent(new window.Event("submit", { bubbles: true, cancelable: true }));
}
async function openInvoicePayment(window) {
  const doc = window.document;
  if (doc.getElementById("creatorDirectoryTab").getAttribute("aria-expanded") !== "true") doc.getElementById("creatorDirectoryTab").click();
  doc.querySelectorAll("#creatorListSummaryBody .creator-workflow-status")[3].click();
  await paymentTick();
}
function fillRights(window, row, rate = "10", months = "2") {
  row.querySelector("[data-ad-rights-rate]").value = rate;
  row.querySelector("[data-ad-rights-months]").value = months;
  row.querySelector("[data-ad-rights-months]").dispatchEvent(new window.Event("input", { bubbles: true }));
}

 test("AD Rights invoices retain row identity through removal, multiple uploads, reopen and replacement", async () => {
  const { window, calls, close } = await openPage({ initialCreators: [savedExecutionCreator()] });
  try {
    await openInvoicePayment(window);
    const doc = window.document;
    const add = () => doc.getElementById("addCreatorAdRightsBtn").click();
    const rows = () => [...doc.querySelectorAll("[data-ad-rights-row]")];
    fillRights(window, rows()[0]);
    attachPaymentAdRightsInvoice(window, rows()[0], "removed.pdf");
    add(); fillRights(window, rows()[1], "20");
    const retained = rows()[1];
    const file = attachPaymentAdRightsInvoice(window, retained, "retained.pdf");
    rows()[0].querySelector("[data-ad-rights-remove]").click();
    add(); fillRights(window, rows()[1], "30");
    attachPaymentAdRightsInvoice(window, rows()[1], "third.pdf");
    assert.equal(rows()[0], retained);
    assert.equal(retained.querySelector("[data-ad-rights-invoice]").files[0], file);
    const ids = [...doc.querySelectorAll("[id]")].map(node => node.id);
    assert.equal(ids.length, new Set(ids).size);
    submitPayment(window); await paymentTick();
    const body = calls.filter(call => call.url.endsWith("/payment")).at(-1).options.body;
    const entries = JSON.parse(body.get("ad_rights_entries"));
    assert.equal(entries.length, 2);
    for (const [index, name] of ["retained.pdf", "third.pdf"].entries()) {
      assert.match(entries[index].entry_id, /^[0-9a-f-]{36}$/i);
      assert.equal(body.get(`ad_rights_invoice_${entries[index].entry_id}`).name, name);
    }
    await openInvoicePayment(window);
    assert.deepEqual(rows().map(row => row.dataset.entryId), entries.map(entry => entry.entry_id));
    assert.deepEqual(rows().map(row => row.querySelector("[data-ad-rights-saved-invoice]").textContent), ["retained.pdf", "third.pdf"]);
    attachPaymentAdRightsInvoice(window, rows()[1], "replacement.pdf");
    submitPayment(window); await paymentTick();
    const second = calls.filter(call => call.url.endsWith("/payment")).at(-1).options.body;
    assert.equal(second.has(`ad_rights_invoice_${entries[0].entry_id}`), false);
    assert.equal(second.get(`ad_rights_invoice_${entries[1].entry_id}`).name, "replacement.pdf");
    assert.equal(JSON.parse(second.get("ad_rights_baseline")).invoices[0].file_name, "retained.pdf");
    await openInvoicePayment(window);
    assert.deepEqual(rows().map(row => row.querySelector("[data-ad-rights-saved-invoice]").textContent), ["retained.pdf", "replacement.pdf"]);
  } finally { close(); }
});

test("AD Rights invoices allow legacy missing files, require new uploads, enforce 20MB and clear blank validity", async () => {
  const { window, calls, close } = await openPage({ initialCreators: [savedExecutionCreator({ payment_ad_rights: "10*2=20;20*3=60" })] });
  try {
    await openInvoicePayment(window);
    const doc = window.document;
    doc.querySelector("[data-ad-rights-remove]").click();
    fillRights(window, doc.querySelector("[data-ad-rights-row]"), "25", "3");
    submitPayment(window); await paymentTick();
    const legacy = JSON.parse(calls.find(call => call.url.endsWith("/payment")).options.body.get("ad_rights_entries"));
    assert.equal(legacy[0].legacy_index, 1);
    await openInvoicePayment(window);
    doc.getElementById("addCreatorAdRightsBtn").click();
    const row = [...doc.querySelectorAll("[data-ad-rights-row]")].at(-1);
    fillRights(window, row);
    const input = row.querySelector("[data-ad-rights-invoice]");
    assert.match(input.validationMessage, /Upload/);
    const file = attachPaymentAdRightsInvoice(window, row);
    Object.defineProperty(file, "size", { configurable: true, value: 20 * 1024 * 1024 + 1 });
    input.dispatchEvent(new window.Event("change", { bubbles: true }));
    assert.match(input.validationMessage, /20 MB/);
    submitPayment(window); await paymentTick();
    assert.equal(calls.filter(call => call.url.endsWith("/payment")).length, 1);
    Object.defineProperty(file, "size", { value: 20 * 1024 * 1024 });
    input.dispatchEvent(new window.Event("change", { bubbles: true }));
    assert.equal(input.validationMessage, "");
    Object.defineProperty(input, "files", { value: [], configurable: true });
    fillRights(window, row, "", "");
    assert.equal(input.validationMessage, "");
    submitPayment(window); await paymentTick();
    assert.equal(calls.filter(call => call.url.endsWith("/payment")).length, 2);
  } finally { close(); }
});

test("AD Rights invoices refuse omitted, nested, mismatched and wrong-creator save metadata", async t => {
  for (const result of [
    { payment_ad_rights_invoices: undefined },
    { payment_ad_rights_invoices: [{ entry_id: "wrong", rate: "10", months: "2", invoice: { path: "x" } }] },
    { id: "different-creator" }
  ]) await t.test(JSON.stringify(result), async () => {
    const { window, close } = await openPage({ initialCreators: [savedExecutionCreator()], paymentSaveResults: [result] });
    try {
      await openInvoicePayment(window);
      const doc = window.document;
      const row = doc.querySelector("[data-ad-rights-row]");
      fillRights(window, row); attachPaymentAdRightsInvoice(window, row);
      submitPayment(window); await paymentTick();
      assert.equal(doc.getElementById("creatorPaymentDialog").open, true);
      assert.match(doc.getElementById("creatorPaymentError").textContent, /not returned|did not match/);
      assert.equal(row.querySelector("[data-ad-rights-invoice]").files.length, 1);
    } finally { close(); }
  });
});

test("AD Rights invoices open synchronously and close failed document windows", async () => {
  const metadata = [{ entry_id: "11111111-1111-4111-8111-111111111111", rate: "10", months: "2", invoice_path: "saved/file.pdf", file_name: "file.pdf", content_type: "application/pdf" }];
  const { window, close } = await openPage({ initialCreators: [savedExecutionCreator({ payment_ad_rights: "10*2=20", payment_ad_rights_invoices: metadata })] });
  try {
    await openInvoicePayment(window);
    let opened = false, closed = false, navigated = "";
    window.open = () => { opened = true; return { document: { body: {} }, location: { replace: url => { navigated = url; } }, close: () => { closed = true; } }; };
    const fetch = window.fetch;
    let finish;
    window.fetch = (url, options) => url.includes("/ad-rights-invoices/") ? (assert.equal(opened, true), new Promise(resolve => { finish = resolve; })) : fetch(url, options);
    const link = window.document.querySelector("[data-ad-rights-saved-invoice]");
    link.click(); assert.equal(opened, true); assert.equal(navigated, "");
    finish({ ok: true, text: async () => JSON.stringify({ data: { url: "https://storage.example.com/invoice" } }) });
    await paymentTick(); assert.equal(navigated, "https://storage.example.com/invoice");
    link.click(); finish({ ok: false, status: 500, text: async () => JSON.stringify({ error: "private detail" }) });
    await paymentTick(); assert.equal(closed, true);
    assert.doesNotMatch(window.document.getElementById("creatorPaymentError").textContent, /private detail/);
  } finally { close(); }
});

test("AD Rights invoices hydrate omitted listing metadata without losing dirty files and lock pending saves", async () => {
  const creator = savedExecutionCreator({ payment_ad_rights: "10*2=20" });
  const metadata = [{ entry_id: "11111111-1111-4111-8111-111111111111", rate: "10", months: "2", invoice_path: "saved/file.pdf", file_name: "file.pdf", content_type: "application/pdf" }];
  const { window, calls, close } = await openPage({ initialCreators: [creator] });
  try {
    const fetch = window.fetch;
    let finishRead, finishSave;
    window.fetch = (url, options) => url === `/api/influencers/${creator.id}` && !options?.method
      ? new Promise(resolve => { finishRead = resolve; })
      : url.endsWith("/payment") ? new Promise(resolve => { finishSave = () => fetch(url, options).then(resolve); }) : fetch(url, options);
    await openInvoicePayment(window);
    const doc = window.document;
    const row = doc.querySelector("[data-ad-rights-row]");
    fillRights(window, row, "12");
    const file = attachPaymentAdRightsInvoice(window, row, "dirty.pdf");
    submitPayment(window);
    assert.equal(finishSave, undefined);
    finishRead({ ok: true, text: async () => JSON.stringify({ data: { ...creator, payment_ad_rights_invoices: metadata } }) });
    await paymentTick();
    assert.equal(row, doc.querySelector("[data-ad-rights-row]"));
    assert.equal(row.querySelector("[data-ad-rights-rate]").value, "12");
    assert.equal(row.querySelector("[data-ad-rights-invoice]").files[0], file);
    submitPayment(window);
    assert.equal(row.querySelector("input").disabled, true);
    assert.equal(doc.getElementById("addCreatorAdRightsBtn").disabled, true);
    doc.getElementById("closeCreatorPaymentBtn").click();
    assert.equal(doc.getElementById("creatorPaymentDialog").open, true);
    await finishSave(); await paymentTick();
    const body = calls.filter(call => call.url.endsWith("/payment")).at(-1).options.body;
    assert.deepEqual(JSON.parse(body.get("ad_rights_baseline")).invoices, metadata);
    assert.equal(JSON.parse(body.get("ad_rights_entries"))[0].entry_id, metadata[0].entry_id);
    assert.equal(body.get(`ad_rights_invoice_${metadata[0].entry_id}`).name, "dirty.pdf");
    assert.equal(doc.getElementById("creatorPaymentDialog").open, false);
  } finally { close(); }
});

test("AD Rights invoices reject concurrent metadata changes during dirty hydration", async () => {
  const metadata = [{ entry_id: "11111111-1111-4111-8111-111111111111", rate: "10", months: "2", invoice_path: "old.pdf", file_name: "old.pdf", content_type: "application/pdf" }];
  const creator = savedExecutionCreator({ payment_ad_rights: "10*2=20", payment_ad_rights_invoices: metadata });
  const { window, calls, close } = await openPage({ initialCreators: [creator] });
  try {
    const fetch = window.fetch;
    let finish;
    window.fetch = (url, options) => url === `/api/influencers/${creator.id}` ? new Promise(resolve => { finish = resolve; }) : fetch(url, options);
    await openInvoicePayment(window);
    fillRights(window, window.document.querySelector("[data-ad-rights-row]"), "12");
    finish({ ok: true, text: async () => JSON.stringify({ data: { ...creator, payment_ad_rights_invoices: [{ ...metadata[0], invoice_path: "new.pdf" }] } }) });
    await paymentTick(); submitPayment(window); await paymentTick();
    assert.equal(calls.some(call => call.url.endsWith("/payment")), false);
    assert.match(window.document.getElementById("creatorPaymentError").textContent, /invoices changed/);
  } finally { close(); }
});

test("Work List filters load all pages and export only matching detailed works", async () => {
  const team = { id: "team-z", employee_name: "Zoe" };
  const profile = { id: "profile-z", name: "Zara Creator", instagram_username: "zara", creator_team: "SOCIAL", assigned_team_member_id: team.id, assigned_team_member_name: team.employee_name, relationship_status: "currently_working" };
  const works = Array.from({ length: 51 }, (_, index) => ({
    id: `work-${index + 1}`,
    creator_profile_id: profile.id,
    title: index === 50 ? "Zara Diwali Work" : `Older Work ${index + 1}`,
    work_status: index === 50 ? "payment_complete" : "approach_complete",
    founder_decision: null,
    team_response_status: null,
    created_at: index === 50 ? "2026-11-04T12:00:00.000Z" : "2026-11-01T12:00:00.000Z",
    creator: index === 50 ? profile : { ...profile, id: "profile-other", name: `Other Creator ${index + 1}`, instagram_username: `other_${index + 1}`, assigned_team_member_id: "team-other", assigned_team_member_name: "Sam" },
    work_data: index === 50 ? { quotation: "12000", negotiated_rate: "9000", execution_date: "2026-11-04", special_notes: "Agreed deliverables" } : {}
  }));
  const { window, calls, close } = await openPage({ splitProfiles: [profile], workDirectory: works });
  try {
    window.URL.createObjectURL = blob => { window.__creatorWorkCsv = blob; return "blob:creator-works"; };
    window.URL.revokeObjectURL = () => {};
    window.document.getElementById("createWorkTabBtn").click();
    const search = window.document.getElementById("creatorWorkSearch");
    search.value = "Zara";
    search.dispatchEvent(new window.Event("input", { bubbles: true }));
    for (let attempt = 0; attempt < 30 && window.document.getElementById("creatorWorkListBody").textContent.indexOf("Zara Diwali Work") < 0; attempt++) {
      await new Promise(resolve => setTimeout(resolve, 10));
    }
    const status = window.document.getElementById("creatorWorkStatusFilter");
    status.value = "payment_complete";
    status.dispatchEvent(new window.Event("change", { bubbles: true }));
    const assignee = window.document.getElementById("creatorWorkAssigneeFilter");
    assignee.value = team.id;
    assignee.dispatchEvent(new window.Event("change", { bubbles: true }));
    const from = window.document.getElementById("creatorWorkDateFrom");
    const to = window.document.getElementById("creatorWorkDateTo");
    from.value = "2026-11-04";
    to.value = "2026-11-04";
    from.dispatchEvent(new window.Event("change", { bubbles: true }));
    to.dispatchEvent(new window.Event("change", { bubbles: true }));
    for (let attempt = 0; attempt < 30 && window.document.getElementById("creatorWorkListBody").textContent.indexOf("Zara Diwali Work") < 0; attempt++) {
      await new Promise(resolve => setTimeout(resolve, 10));
    }
    const bodyText = window.document.getElementById("creatorWorkListBody").textContent;
    assert.match(bodyText, /Zara Diwali Work/);
    assert.doesNotMatch(bodyText, /Older Work/);
    assert.ok(calls.some(call => call.url.includes("offset=50")), "filter should load beyond the first page");

    const exportButton = window.document.getElementById("exportCreatorWorksCsvBtn");
    assert.equal(exportButton.disabled, false);
    exportButton.click();
    for (let attempt = 0; attempt < 30 && !window.__creatorWorkCsv; attempt++) await new Promise(resolve => setTimeout(resolve, 10));
    const csv = await window.__creatorWorkCsv.text();
    assert.match(csv, /Zara Diwali Work/);
    assert.match(csv, /Work Detail: special_notes/);
    assert.match(csv, /Agreed deliverables/);
    assert.doesNotMatch(csv, /Older Work/);
    assert.ok(calls.some(call => call.url.includes("includeDetails=1")), "export should request detailed work data");
  } finally { close(); }
});

test("Work List details show full creator history while highlighting the selected work", async () => {
  const profile = {
    id: "profile-multi-status",
    name: "Dummy Creator",
    instagram_username: "dummy",
    creator_team: "SOCIAL",
    relationship_status: "currently_working",
    works: [
      {
        id: "work-rejected",
        creator_profile_id: "profile-multi-status",
        title: "Rejected campaign",
        work_status: "rejected",
        founder_decision: "rejected",
        created_at: "2026-11-06T12:00:00.000Z",
        rejection_reason: "Not good enough",
        work_data: { rejection_reason: "Not good enough" }
      },
      {
        id: "work-active",
        creator_profile_id: "profile-multi-status",
        title: "Active campaign",
        work_status: "negotiation_complete",
        founder_decision: "approved",
        created_at: "2026-11-05T12:00:00.000Z",
        work_data: {}
      }
    ]
  };
  const { window, calls, close } = await openPage({
    splitProfiles: [profile],
    workDirectory: profile.works.map(work => ({ ...work, creator: profile }))
  });
  try {
    const doc = window.document;
    doc.getElementById("createWorkTabBtn").click();
    for (let attempt = 0; attempt < 30 && !doc.getElementById("creatorWorkListBody").textContent.includes("Rejected campaign"); attempt++) {
      await new Promise(resolve => setTimeout(resolve, 10));
    }
    const status = doc.getElementById("creatorWorkStatusFilter");
    status.value = "rejected";
    status.dispatchEvent(new window.Event("change", { bubbles: true }));
    await new Promise(resolve => setImmediate(resolve));
    assert.match(doc.getElementById("creatorWorkListBody").textContent, /Rejected campaign/);
    assert.doesNotMatch(doc.getElementById("creatorWorkListBody").textContent, /Active campaign/);
    assert.match(doc.getElementById("creatorWorkListBody").textContent, /Reason: Not good enough/);

    const callsBeforeDetails = calls.length;
    doc.querySelector("#creatorWorkListBody button").click();
    for (let attempt = 0; attempt < 30 && !doc.querySelector(".creator-work-history-card__selected"); attempt++) {
      await new Promise(resolve => setTimeout(resolve, 10));
    }
    const detailCalls = calls.slice(callsBeforeDetails);
    assert.equal(detailCalls.filter(call => /\/api\/creator-works\/[^/]+\/history$/.test(call.url)).length, 1);
    assert.equal(detailCalls.filter(call => /\/api\/creator-works\/[^/]+$/.test(call.url)).length, 0);
    assert.equal(doc.querySelectorAll(".creator-work-history-card").length, 2);
    assert.match(doc.getElementById("creatorHistoryDialogBody").textContent, /Not good enough/);
    assert.match(doc.getElementById("creatorHistoryDialogBody").textContent, /Active campaign/);
  } finally { close(); }
});
