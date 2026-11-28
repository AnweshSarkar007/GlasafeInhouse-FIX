const test = require("node:test");
const assert = require("node:assert/strict");
const { normalizeProfile, normalizeFollowup, normalizeApproach, normalizeApproachCommunicationFiles, normalizeCreatorWorkflowNegotiation, normalizeCreatorExecution, normalizePaymentAdRights, normalizeAcceptedDetails, createCreator, createCreatorProfile, createCreatorWork, listCreators, getCreatorHistory, listCreatorProfileFollowups, updateCreatorApproach, updateCreatorWorkflowNegotiation, confirmCreatorWorkflowNegotiation, updateCreatorPayment, updateFollowupFounderPrice, deleteFollowup, decideCreatorWork, respondToCreatorWorkOffer } = require("../services/influencerCore");

test("profile inputs are normalized to the two-table schema without accepting client-owned columns", () => {
  const profile = normalizeProfile({
    name: "  Aanya Sharma ", instagram_username: "  Aanya.Creates ", followers_count: "9007199254740993",
    previously_worked: false, content_categories: ["Beauty", " Lifestyle "],
    manager_contact_number: " +91 91234 56789 ", manager_email: "manager@example.com",
    assigned_team_member_id: null, id: "overridden", created_at: "yesterday"
  });
  assert.equal(profile.name, "Aanya Sharma");
  assert.equal(profile.instagram_username, "aanya.creates");
  assert.equal(profile.followers_count, "9007199254740993");
  assert.equal(profile.previously_worked, false);
  assert.equal(profile.relationship_status, "previously_worked");
  assert.equal(profile.manager_contact_number, "+91 91234 56789");
  assert.equal(profile.manager_email, "manager@example.com");
  assert.deepEqual(profile.content_categories, ["Beauty", "Lifestyle"]);
  assert.equal("id" in profile, false);
  assert.equal("created_at" in profile, false);
});

test("profile relationship status accepts only the two supported values", () => {
  const base = { name: "A", instagram_username: "a_creator", followers_count: "1", previously_worked: false };
  assert.equal(normalizeProfile({ ...base, relationship_status: "currently_working" }).relationship_status, "currently_working");
  assert.throws(() => normalizeProfile({ ...base, relationship_status: "prospect" }), /relationship status/i);
});

test("creator history groups repeat campaigns and totals paid videos and AD Rights", async () => {
  const db = {
    from(table) {
      assert.equal(table, "influencers");
      return {
        select() { return this; },
        eq(column, value) { assert.equal(column, "instagram_username"); assert.equal(value, "aanya_style"); return this; },
        async order(column, options) {
          assert.equal(column, "created_at");
          assert.deepEqual(options, { ascending: false });
          return { data: [
            { id: "campaign-2", instagram_username: "aanya_style", payment_invoice_path: "invoice.pdf", first_quote: { videos: [{}, {}] }, quotation: "5000.00", video_total: "3500.00", negotiated_rate: "3500.00", accepted_quotation_price: "3500.00", execution_date: "2026-10-12", payment_ad_rights: "100*12=1200;250*2=500", ad_rights_total: "1700.00" },
            { id: "campaign-1", instagram_username: "aanya_style", payment_invoice_path: null, first_quote: { videos: [{}] }, quotation: "2000.00", video_total: "2000.00", negotiated_rate: "1800.00", execution_date: "2026-09-05", payment_ad_rights: "50*2=100", ad_rights_total: "100.00" }
          ], error: null };
        }
      };
    }
  };
  const history = await getCreatorHistory(db, "@Aanya_Style");
  assert.equal(history.total_records, 2);
  assert.equal(history.paid_records, 1);
  assert.equal(history.total_paid_video_count, 2);
  assert.equal(history.total_paid_video_amount, "3500.00");
  assert.equal(history.total_paid_ad_rights_amount, "1700.00");
  assert.equal(history.total_paid_amount, "7000.00");
  assert.equal(history.records[0].paid_ad_rights_amount, "1700.00");
  assert.equal(history.records[1].paid_video_count, 0);
  assert.equal(history.records[1].paid_total_amount, "1800.00");
  assert.equal(history.records[0].quotation, "5000.00");
  assert.equal(history.records[0].negotiated_rate, "3500.00");
  assert.equal(history.records[0].execution_date, "2026-10-12");
});

test("creator history total includes negotiated rates when invoices are not yet saved", async () => {
  const rates = ["7000", "6000", "12000", "7000", "8000", "6000", "8000", "10000"];
  const db = {
    from(table) {
      assert.equal(table, "influencers");
      return {
        select() { return this; },
        eq(column, value) { assert.equal(column, "instagram_username"); assert.equal(value, "krishna_ganguli"); return this; },
        async order() {
          return { data: rates.map((rate, index) => ({
            id: `campaign-${index}`,
            instagram_username: "krishna_ganguli",
            payment_invoice_path: null,
            negotiated_rate: rate,
            accepted_quotation_price: null,
            quotation: rate,
            payment_ad_rights: null,
            total_amount_spent: null
          })), error: null };
        }
      };
    }
  };
  const history = await getCreatorHistory(db, "@krishna_ganguli");
  assert.equal(history.total_records, 8);
  assert.equal(history.paid_records, 0);
  assert.equal(history.total_paid_amount, "64000.00");
  assert.equal(history.records[0].paid_total_amount, "7000.00");
});

test("follow-up inputs preserve exact price and timezone-aware timestamps", () => {
  const followup = normalizeFollowup({
    topic_discussed: " First call ", quoted_price: "12500.50", status: "pending",
    contacted_at: "2026-10-22T10:30:00.000Z", discussion_notes: " agreed ", influencer_id: "forged"
  });
  assert.equal(followup.topic_discussed, "First call");
  assert.equal(followup.quoted_price, "12500.50");
  assert.equal(followup.contacted_at, "2026-10-22T10:30:00.000Z");
  assert.equal("influencer_id" in followup, false);
});

test("profile follow-up history merges new profile rows with linked legacy campaign rows without duplicates", async () => {
  const profileId = "00000000-0000-4000-8000-000000000030";
  const legacyId = "00000000-0000-4000-8000-000000000031";
  const profileRow = { id: "00000000-0000-4000-8000-000000000032", creator_profile_id: profileId, influencer_id: legacyId, topic_discussed: "Profile call", quoted_price: "9000.00", created_at: "2026-11-12T10:00:00.000Z" };
  const legacyRow = { id: "00000000-0000-4000-8000-000000000033", influencer_id: legacyId, topic_discussed: "Older campaign call", quoted_price: "8000.00", created_at: "2026-11-10T10:00:00.000Z" };
  const responses = {
    influencer_followups: { profile: [profileRow], legacy: [profileRow, legacyRow] },
    creator_works: [{ legacy_influencer_id: legacyId }]
  };
  const db = {
    from(table) {
      const state = { table, mode: null };
      return {
        select() { return this; },
        eq(column, value) { state.mode = table === "creator_works" ? "works" : column === "creator_profile_id" ? "profile" : state.mode; return this; },
        in() { state.mode = "legacy"; return this; },
        then(resolve, reject) {
          const data = table === "creator_works"
            ? responses.creator_works
            : responses.influencer_followups[state.mode] || [];
          return Promise.resolve({ data, error: null }).then(resolve, reject);
        }
      };
    }
  };
  const result = await listCreatorProfileFollowups(db, profileId, { offset: 0, limit: 50 });
  assert.equal(result.total, 2);
  assert.deepEqual(result.data.map(row => row.id), [profileRow.id, legacyRow.id]);
  assert.equal(result.data[0].quoted_price, "9000.00");
  assert.equal(result.data[1].quoted_price, "8000.00");
});

test("Approach data is normalized and saved with server-calculated quote totals", async () => {
  const creatorId = "00000000-0000-4000-8000-000000000001";
  let updatePayload;
  const db = {
    from(table) {
      assert.equal(table, "influencers");
      return {
        update(payload) { updatePayload = payload; return this; },
        eq() { return this; }, is() { return this; },
        select() { return this; },
        async maybeSingle() { return { data: { id: creatorId, ...updatePayload }, error: null }; }
      };
    }
  };
  const saved = await updateCreatorApproach(db, creatorId, {
    concept_idea: "Launch a creator reel for the new product",
    concept_link: "https://example.com/concept",
    script_link: "https://example.com/script",
    remarks: "Share the first draft after approval.",
    approach_date: "2026-10-28",
    approached_via: "whatsapp",
    quote: {
      videos: [{ video_cost: "15000", ad_rights_months: "12", ad_rights_amount: "12" }],
      ad_rights: [{ months: "6", amount: "3000" }]
    },
    communication_files: [{
      id: "communication-1",
      path: "creator-approach-communication/communication-1-whatsapp.png",
      file_name: "whatsapp.png",
      content_type: "image/png",
      size: "2048"
    }]
  });
  assert.equal(updatePayload.approached_via, "Whatsapp");
  assert.equal(updatePayload.video_total, "15000.00");
  assert.equal(updatePayload.ad_rights_total, "18144.00");
  assert.equal(updatePayload.quotation, "33144.00");
  assert.equal(updatePayload.approach_completed, true);
  assert.deepEqual(updatePayload.approach_communication_files, [{
    id: "communication-1",
    path: "creator-approach-communication/communication-1-whatsapp.png",
    file_name: "whatsapp.png",
    content_type: "image/png",
    size: "2048"
  }]);
  assert.equal(saved.id, creatorId);
});

test("Approach concept and link fields may be omitted", () => {
  const approach = normalizeApproach({
    approach_date: "2026-10-28",
    approached_via: "whatsapp",
    quote: { videos: [{ video_cost: "15000" }], ad_rights: [] }
  });
  assert.equal(approach.approach_concept_idea, null);
  assert.equal(approach.approach_concept_link, null);
  assert.equal(approach.approach_script_link, null);
});

test("Approach communication file metadata requires a bounded list with safe scalar values", () => {
  assert.deepEqual(normalizeApproachCommunicationFiles([{
    id: "communication-1",
    path: "creator-approach-communication/file.png",
    file_name: "file.png",
    content_type: "image/png",
    size: "1024"
  }]), [{
    id: "communication-1",
    path: "creator-approach-communication/file.png",
    file_name: "file.png",
    content_type: "image/png",
    size: "1024"
  }]);
  assert.throws(() => normalizeApproachCommunicationFiles([{ id: "", path: "x", file_name: "x", size: 1 }]), /Communication file 1 id/);
});

test("creator workflow Negotiation is validated against the saved First Quote and persisted", async () => {
  const creatorId = "00000000-0000-4000-8000-000000000001";
  const accepted = normalizeCreatorWorkflowNegotiation({
    negotiated_rate: "30000",
    negotiation_decision: "awaiting_founder_confirmation",
    negotiation_next_action: "founder_confirmation",
    negotiation_rounds: [
      { quotation_number: 2, price: "50000", status: "renegotiate" },
      { quotation_number: 3, price: "30000", status: "accepted" }
    ],
    accepted_quotation_number: 3,
    accepted_quotation_price: "30000",
    negotiation_completed: false,
    payment_available: false
  }, "100000");
  assert.equal(accepted.negotiated_rate, "30000");
  assert.equal(accepted.accepted_quotation_price, "30000");
  assert.equal(accepted.negotiation_rounds[1].status, "accepted");
  assert.throws(() => normalizeCreatorWorkflowNegotiation({
    negotiated_rate: "5000",
    negotiation_decision: "awaiting_founder_confirmation",
    negotiation_next_action: "founder_confirmation",
    negotiation_rounds: [{ quotation_number: 2, price: "3000.01", status: "accepted" }],
    accepted_quotation_number: 2,
    accepted_quotation_price: "3000.01",
    negotiation_completed: false,
    payment_available: false
  }, "10000"), /Our Quotation Limit/);

  let updatePayload;
  let operation = "read";
  const db = {
    from(table) {
      if (table === "creator_works") {
        return { select() { return this; }, eq() { return this; }, async maybeSingle() { return { data: null, error: null }; } };
      }
      assert.equal(table, "influencers");
      return {
        select() { return this; },
        update(payload) { operation = "update"; updatePayload = payload; return this; },
        eq() { return this; }, is() { return this; },
        async maybeSingle() {
          return operation === "read"
            ? { data: { id: creatorId, quotation: "100000" }, error: null }
            : { data: { id: creatorId, ...updatePayload }, error: null };
        }
      };
    }
  };
  const saved = await updateCreatorWorkflowNegotiation(db, creatorId, {
    negotiated_rate: "30000",
    negotiation_decision: "awaiting_founder_confirmation",
    negotiation_next_action: "founder_confirmation",
    negotiation_rounds: [],
    accepted_quotation_number: 1,
    accepted_quotation_price: "30000",
    negotiation_completed: false,
    payment_available: false
  });
  assert.equal(updatePayload.negotiation_decision, "awaiting_founder_confirmation");
  assert.equal(updatePayload.accepted_quotation_number, 1);
  assert.equal(updatePayload.negotiation_completed, false);
  assert.equal(saved.negotiated_rate, "30000");
});

test("Founder confirmation unlocks Execution only for a valid pending quotation", async () => {
  const creatorId = "00000000-0000-4000-8000-000000000001";
  let updatePayload;
  let operation = "read";
  const db = {
    from(table) {
      assert.equal(table, "influencers");
      return {
        select() { return this; },
        update(payload) { operation = "update"; updatePayload = payload; return this; },
        eq() { return this; }, is() { return this; },
        async maybeSingle() {
          if (operation === "update") return { data: { id: creatorId, ...updatePayload }, error: null };
          return { data: {
            id: creatorId,
            quotation: "100000.00",
            negotiation_decision: "awaiting_founder_confirmation",
            negotiation_rounds: [
              { quotation_number: 2, price: "50000.00", status: "renegotiate" },
              { quotation_number: 3, price: "30000.00", status: "accepted" }
            ],
            accepted_quotation_number: 3,
            accepted_quotation_price: "30000.00"
          }, error: null };
        }
      };
    }
  };
  const saved = await confirmCreatorWorkflowNegotiation(db, creatorId);
  assert.equal(updatePayload.negotiation_decision, "founder_confirmed");
  assert.equal(updatePayload.negotiation_next_action, "execution");
  assert.equal(updatePayload.negotiation_completed, true);
  assert.equal(updatePayload.payment_available, false);
  assert.equal(saved.negotiation_decision, "founder_confirmed");
});

test("accepted creator details accept blank future-fill fields and validate ad links", () => {
  assert.deepEqual(normalizeAcceptedDetails({
    active_ad_link: "https://example.com/ad/123",
    active_domain: "Beauty",
    active_language: "Hindi",
    active_time: "6 months"
  }), {
    active_ad_link: "https://example.com/ad/123",
    active_domain: "Beauty",
    active_language: "Hindi",
    active_time: "6 months"
  });
  assert.deepEqual(normalizeAcceptedDetails({}), {
    active_ad_link: null,
    active_domain: null,
    active_language: null,
    active_time: null
  });
  assert.throws(() => normalizeAcceptedDetails({ active_ad_link: "javascript:alert(1)" }), /HTTP or HTTPS/);
});

test("unsafe numbers, excessive decimals and impossible calendar dates are rejected", () => {
  const base = { name: "Aanya", instagram_username: "aanya", followers_count: "100", previously_worked: false };
  assert.throws(() => normalizeProfile({ ...base, followers_count: Number("9007199254740993") }), /whole number/);
  assert.throws(() => normalizeFollowup({ topic_discussed: "Call", quoted_price: "12.345" }), /decimal places/);
  assert.throws(() => normalizeFollowup({ topic_discussed: "Call", contacted_at: "2026-02-30T10:00:00Z" }), /valid date/);
  assert.throws(() => normalizeFollowup({ topic_discussed: "Call", next_followup_at: "2026-10-22T10:30" }), /timezone/);
});

test("execution inputs normalize products, quantities, dates and calculated costs", () => {
  const execution = normalizeCreatorExecution({
    products: [
      { component_name: "Glass Bottle", quantity: 3 },
      { component_name: " glass bottle ", quantity: 1 }
    ],
    contract_path: "creator-execution-contracts/contract.pdf",
    contract_file_name: "contract.pdf",
    tracking_link: "",
    dispatch_date: "2026-10-29",
    product_reached_date: "2026-10-31",
    execution_link: "https://instagram.com/reel/123",
    execution_date: "2026-11-01",
    product_cost: "100.00",
    delivery_cost: "50.00",
    advance: "1000.00"
  }, "4500.00");
  assert.deepEqual(execution.execution_products, [{ component_name: "Glass Bottle", quantity: 4 }]);
  assert.equal(execution.execution_creator_cost, undefined);
  assert.equal(execution.execution_total_cost, "4650.00");
  assert.equal(execution.execution_remaining, "3500.00");
  assert.equal(execution.execution_dispatch_date, "2026-10-29");
  assert.equal(execution.execution_tracking_link, null);
  assert.throws(() => normalizeCreatorExecution({ ...execution, execution_products: undefined }), /Products to dispatch/);
});

test("execution completion fields can be left blank for later editing", () => {
  const execution = normalizeCreatorExecution({
    products: [{ component_name: "Glass Bottle", quantity: 1 }],
    contract_path: "creator-execution-contracts/contract.pdf",
    contract_file_name: "contract.pdf",
    tracking_link: "https://tracking.example.com/order/123",
    dispatch_date: "2026-10-29",
    product_reached_date: "",
    execution_link: "",
    execution_date: "2026-11-01",
    product_cost: "100.00",
    delivery_cost: "",
    advance: "1000.00"
  }, "4500.00");
  assert.equal(execution.execution_product_reached_date, null);
  assert.equal(execution.execution_link, null);
  assert.equal(execution.execution_delivery_cost, null);
  assert.equal(execution.execution_total_cost, "4600.00");
});

test("Payment reuses the saved Execution contract instead of accepting a second contract", async () => {
  const creatorId = "00000000-0000-4000-8000-000000000001";
  const executionContractPath = "creator-execution-contracts/contract.pdf";
  let updatePayload;
  let fromCalls = 0;
  const db = {
    from(table) {
      assert.equal(table, "influencers");
      fromCalls += 1;
      return {
        update(payload) { updatePayload = payload; return this; },
        eq() { return this; }, is() { return this; },
        select() { return this; },
        async maybeSingle() {
          return fromCalls === 1
            ? { data: { id: creatorId, execution_saved_at: "2026-10-29T15:00:00.000Z", execution_date: "2026-11-01", execution_contract_path: executionContractPath }, error: null }
            : { data: { id: creatorId, execution_contract_path: executionContractPath, ...updatePayload }, error: null };
        }
      };
    }
  };
  const saved = await updateCreatorPayment(db, creatorId, {
    contract_date: "2026-10-29",
    payment_terms: "50% advance, 50% after posting",
    unpaid_payment_date: "2026-11-01",
    invoice_path: "creator-payment-invoices/invoice.pdf"
  });
  assert.equal("payment_contract_path" in updatePayload, false);
  assert.equal(updatePayload.payment_contract_date, "2026-11-01");
  assert.equal(saved.execution_contract_path, executionContractPath);
});

test("Payment terms can be blank while an existing invoice is reused", async () => {
  const creatorId = "00000000-0000-4000-8000-000000000001";
  let updatePayload;
  let fromCalls = 0;
  const db = {
    from(table) {
      assert.equal(table, "influencers");
      fromCalls += 1;
      return {
        update(payload) { updatePayload = payload; return this; },
        eq() { return this; }, is() { return this; },
        select() { return this; },
        async maybeSingle() {
          return fromCalls === 1
            ? { data: {
                id: creatorId,
                execution_saved_at: "2026-10-29T15:00:00.000Z",
                execution_contract_path: "creator-execution-contracts/contract.pdf",
                payment_invoice_path: "creator-payment-invoices/invoice.pdf"
              }, error: null }
            : { data: { id: creatorId, execution_contract_path: "creator-execution-contracts/contract.pdf", ...updatePayload }, error: null };
        }
      };
    }
  };
  await updateCreatorPayment(db, creatorId, {
    contract_date: "",
    payment_terms: "",
    unpaid_payment_date: "",
    invoice_path: null
  });
  assert.equal(updatePayload.payment_contract_date, null);
  assert.equal(updatePayload.payment_terms, null);
  assert.equal(updatePayload.payment_unpaid_date, null);
  assert.equal(updatePayload.payment_invoice_path, "creator-payment-invoices/invoice.pdf");
});

test("Payment AD Rights normalizes the optional pair into one canonical string", () => {
  assert.deepEqual(normalizePaymentAdRights({ ad_rights_rate: "100", ad_rights_months: "12" }), {
    provided: true,
    value: "100*12=1200"
  });
  assert.deepEqual(normalizePaymentAdRights({
    ad_rights_entries: JSON.stringify([{ rate: "100", months: "12" }, { rate: "250.50", months: "2" }])
  }), {
    provided: true,
    value: "100*12=1200;250.50*2=501"
  });
  assert.deepEqual(normalizePaymentAdRights({ ad_rights_rate: "100.25", ad_rights_months: "2" }), {
    provided: true,
    value: "100.25*2=200.5"
  });
  assert.deepEqual(normalizePaymentAdRights({ ad_rights_rate: "", ad_rights_months: "" }), { provided: true, value: null });
  assert.deepEqual(normalizePaymentAdRights({}, {}), { provided: false, value: null });
  assert.throws(() => normalizePaymentAdRights({ ad_rights_rate: "100" }), /entered together/);
  assert.throws(() => normalizePaymentAdRights({ ad_rights_rate: "100", ad_rights_months: "0" }), /positive whole number/);
  assert.throws(() => normalizePaymentAdRights({ ad_rights_rate: "100.001", ad_rights_months: "1" }), /at most two decimal places/);
  assert.throws(() => normalizePaymentAdRights({ ad_rights_rate: "10000000000", ad_rights_months: "1" }), /at most two decimal places/);
  assert.throws(() => normalizePaymentAdRights({ ad_rights_rate: "100", ad_rights_months: "2147483648" }), /positive whole number/);
});

test("Unversioned Payment clients cannot change AD Rights", async () => {
  const db = { from() { return {
    select() { return this; }, eq() { return this; },
    async maybeSingle() { return { data: { execution_saved_at: "saved", execution_contract_path: "contract" } }; }
  }; } };
  await assert.rejects(updateCreatorPayment(db, "00000000-0000-4000-8000-000000000001", {
    ad_rights_rate: "100", ad_rights_months: "12"
  }), /Reload Payment/);
});

test("creator lists use the requested team scope while all remains available for founders", async () => {
  const calls = [];
  const db = {
    async rpc(name, params) {
      calls.push({ name, params });
      return { data: { data: [], total: 0, hasMore: false }, error: null };
    }
  };
  await listCreators(db, { team: "marketing", offset: "0", limit: "50" });
  await listCreators(db, { team: "all", offset: "0", limit: "50" });
  assert.deepEqual(calls, [
    { name: "list_influencers_page_by_team", params: { p_offset: 0, p_limit: 50, p_team: "MARKETING" } },
    { name: "list_influencers_page", params: { p_offset: 0, p_limit: 50 } }
  ]);
  await assert.rejects(() => listCreators(db, { team: "other" }), /social or performance/);
});

test("dispatch products return unique non-empty component names", async () => {
  const { listDispatchProducts } = require("../services/influencerCore");
  const db = {
    from(table) {
      assert.equal(table, "product_map_items");
      return {
        select(columns) {
          assert.equal(columns, "component_name, db_price");
          return Promise.resolve({
            data: [
              { component_name: "Glass Bottle", db_price: "100.00" },
              { component_name: " glass bottle ", db_price: "100.00" },
              { component_name: "Serum", db_price: "250.50" },
              { component_name: "", db_price: "0.00" },
              { component_name: null, db_price: "0.00" }
            ],
            error: null
          });
        }
      };
    }
  };
  assert.deepEqual(await listDispatchProducts(db), [
    { component_name: "Glass Bottle", db_price: "100.00" },
    { component_name: "Serum", db_price: "250.50" }
  ]);
});

test("creator saves repair the team when an older create RPC falls back to SOCIAL", async () => {
  let updatePayload;
  const db = {
    async rpc() {
      return { data: { profile: { id: "00000000-0000-4000-8000-000000000001", creator_team: "SOCIAL" }, followup: null }, error: null };
    },
    from(table) {
      assert.equal(table, "influencers");
      return {
        update(payload) { updatePayload = payload; return this; },
        eq() { return this; }, is() { return this; },
        select() { return this; },
        async maybeSingle() { return { data: { id: "00000000-0000-4000-8000-000000000001", creator_team: "MARKETING" }, error: null }; }
      };
    }
  };
  const result = await createCreator(db, {
    profile: { name: "Aanya", instagram_username: "aanya", followers_count: "100", previously_worked: false, creator_team: "marketing" }
  });
  assert.deepEqual(updatePayload, { creator_team: "MARKETING" });
  assert.equal(result.profile.creator_team, "MARKETING");
});

test("an inactive assignee is rejected before creating a profile", async () => {
  let wrote = false;
  const db = {
    from(table) {
      assert.equal(table, "employee_users");
      return { select() { return this; }, eq() { return this; }, is() { return this; }, async maybeSingle() { return { data: null, error: null }; } };
    },
    async rpc() { wrote = true; return { data: {}, error: null }; }
  };
  await assert.rejects(() => createCreator(db, { profile: {
    name: "Aanya", instagram_username: "aanya", followers_count: "100", previously_worked: false,
    assigned_team_member_id: "00000000-0000-4000-8000-000000000002"
  } }), /active team member/);
  assert.equal(wrote, false);
});

test("creating a saved creator then creating work uses separate profile storage and the atomic work RPC", async () => {
  const profileId = "00000000-0000-4000-8000-000000000020";
  const workId = "00000000-0000-4000-8000-000000000021";
  let insertedProfile;
  let rpcCall;
  const db = {
    from(table) {
      assert.equal(table, "creator_profiles");
      return {
        select() { return this; },
        eq() { return this; },
        async maybeSingle() { return { data: null, error: null }; },
        insert(payload) { insertedProfile = payload; return this; },
        async single() { return { data: { id: profileId, ...insertedProfile }, error: null }; }
      };
    },
    async rpc(name, params) {
      rpcCall = { name, params };
      return { data: { id: workId, creator_profile_id: params.p_creator_profile_id, title: params.p_title, work_status: "not_started" }, error: null };
    }
  };
  const profile = await createCreatorProfile(db, { name: "Zara Creator", instagram_username: "zara_creator", creator_team: "SOCIAL", followers_count: 1000 });
  const work = await createCreatorWork(db, profile.id, { title: "Diwali Campaign", brief: "One short-form video" });
  assert.equal(insertedProfile.name, "Zara Creator");
  assert.equal(profile.relationship_status, "not_worked_yet");
  assert.deepEqual(rpcCall, { name: "create_creator_work", params: { p_creator_profile_id: profileId, p_title: "Diwali Campaign", p_brief: "One short-form video", p_created_by: null } });
  assert.equal(work.id, workId);
});

test("Founder quote approval waits for the team response instead of marking the creator accepted", async () => {
  const workId = "00000000-0000-4000-8000-000000000010";
  const legacyId = "00000000-0000-4000-8000-000000000011";
  const actorId = "00000000-0000-4000-8000-000000000012";
  const updates = [];
  const work = {
    id: workId, legacy_influencer_id: legacyId, founder_decision: "pending",
    founder_decision_type: "initial_quote", team_counter_price: null
  };
  const creator = { id: legacyId, quotation: "12000", negotiated_rate: null };
  const db = {
    from(table) {
      let payload = null;
      return {
        select() { return this; },
        eq() { return this; },
        update(value) { payload = value; updates.push({ table, payload }); return this; },
        async maybeSingle() {
          if (payload) return { data: { id: table === "creator_works" ? workId : legacyId }, error: null };
          return { data: table === "creator_works" ? work : creator, error: null };
        }
      };
    }
  };

  const saved = await decideCreatorWork(db, workId, { action: "renegotiate", price: "9000" }, actorId);
  assert.equal(saved.founder_decision, "approved");
  assert.equal(saved.team_response_status, "pending");
  const legacyUpdate = updates.find(update => update.table === "influencers").payload;
  assert.equal(legacyUpdate.quotation_status, "negotiating");
  assert.equal(legacyUpdate.accepted_quotation_price, undefined);
  assert.equal(legacyUpdate.negotiation_completed, undefined);
});

test("team counter returns to Founder and accepting it closes Negotiation", async () => {
  const workId = "00000000-0000-4000-8000-000000000030";
  const legacyId = "00000000-0000-4000-8000-000000000031";
  const actorId = "00000000-0000-4000-8000-000000000032";
  let work = { id: workId, legacy_influencer_id: legacyId, founder_decision: "approved", founder_offer_price: "10000", team_response_status: "pending" };
  const updates = [];
  const responseDb = {
    from(table) {
      let payload = null;
      return {
        select() { return this; }, eq() { return this; },
        update(value) { payload = value; updates.push({ table, payload }); return this; },
        async maybeSingle() {
          if (!payload) return { data: work, error: null };
          work = { ...work, ...payload };
          return { data: { id: workId }, error: null };
        }
      };
    }
  };
  const counter = await respondToCreatorWorkOffer(responseDb, workId, { action: "renegotiate", price: "9500", note: "Creator needs this rate" }, actorId);
  assert.equal(counter.founder_decision, "pending");
  assert.equal(work.founder_decision_type, "team_counter");
  assert.equal(work.team_response_status, "countered");
  assert.equal(work.team_counter_price, "9500");

  const legacyUpdates = [];
  const decisionDb = {
    from(table) {
      let payload = null;
      return {
        select() { return this; }, eq() { return this; },
        update(value) { payload = value; legacyUpdates.push({ table, payload }); return this; },
        async maybeSingle() {
          if (!payload) return { data: table === "creator_works" ? work : { id: legacyId, quotation: "12000", negotiated_rate: "9500" }, error: null };
          work = { ...work, ...payload };
          return { data: { id: table === "creator_works" ? workId : legacyId }, error: null };
        }
      };
    }
  };
  const accepted = await decideCreatorWork(decisionDb, workId, { action: "accept" }, actorId);
  assert.equal(accepted.team_response_status, "accepted");
  assert.equal(work.team_response_status, "accepted");
  const acceptedLegacy = legacyUpdates.find(update => update.table === "influencers").payload;
  assert.equal(acceptedLegacy.negotiation_completed, true);
  assert.equal(acceptedLegacy.accepted_quotation_price, "9500");
});

test("saving a founder counter-offer also updates its required next follow-up date", async () => {
  const creatorId = "00000000-0000-4000-8000-000000000001";
  const followupId = "00000000-0000-4000-8000-000000000002";
  let updatePayload;
  const db = {
    from(table) {
      assert.equal(table, "influencer_followups");
      return {
        update(payload) { updatePayload = payload; return this; },
        eq() { return this; }, is() { return this; },
        select() { return this; },
        async maybeSingle() {
          return {
            data: {
              id: followupId,
              influencer_id: creatorId,
              founder_price: "12000.50",
              next_followup_at: "2026-10-30T18:30:00.000Z"
            },
            error: null
          };
        }
      };
    }
  };
  const saved = await updateFollowupFounderPrice(db, creatorId, followupId, {
    founder_price: "12000.50",
    next_followup_at: "2026-10-30T18:30:00.000Z"
  });
  assert.equal(updatePayload.founder_price, "12000.50");
  assert.equal(updatePayload.next_followup_at, "2026-10-30T18:30:00.000Z");
  assert.equal(updatePayload.price_history.length, 1);
  assert.deepEqual(updatePayload.price_history[0], {
    party: "Founder",
    amount: "12000.50",
    at: updatePayload.price_history[0].at
  });
  assert.equal(saved.founder_price, "12000.50");
  assert.equal(saved.next_followup_at, "2026-10-30T18:30:00.000Z");
  await assert.rejects(() => updateFollowupFounderPrice(db, creatorId, followupId, { founder_price: "12000.50" }), /Next follow-up date is required/);
});

test("deleting a follow-up is scoped to its creator", async () => {
  const creatorId = "00000000-0000-4000-8000-000000000001";
  const followupId = "00000000-0000-4000-8000-000000000002";
  const filters = [];
  const db = {
    from(table) {
      assert.equal(table, "influencer_followups");
      return {
        delete() { return this; },
        eq(column, value) { filters.push([column, value]); return this; },
        select() { return this; },
        async maybeSingle() { return { data: { id: followupId, influencer_id: creatorId }, error: null }; }
      };
    }
  };
  const deleted = await deleteFollowup(db, creatorId, followupId);
  assert.deepEqual(filters, [["id", followupId], ["influencer_id", creatorId]]);
  assert.deepEqual(deleted, { id: followupId, influencer_id: creatorId });
});
