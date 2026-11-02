const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const http = require("node:http");
const jwt = require("jsonwebtoken");

const enginePath = process.env.INFLUENCER_PGLITE_PATH;

test("authenticated HTTP saves and reads real isolated PostgreSQL creator and follow-up rows", {
  skip: !enginePath && "Set INFLUENCER_PGLITE_PATH to run against isolated PostgreSQL"
}, async () => {
  const { PGlite } = require(enginePath);
  const pg = new PGlite();
  const employeeId = "00000000-0000-4000-8000-000000000001";
  process.env.SUPABASE_URL = "http://127.0.0.1:1";
  process.env.SUPABASE_SERVICE_ROLE_KEY = "isolated-test-only";
  process.env.JWT_SECRET = "isolated-jwt-test-only";
  try {
    await pg.exec("CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role BYPASSRLS; CREATE TABLE public.employee_users (id uuid PRIMARY KEY, is_active boolean NOT NULL DEFAULT true);");
    await pg.query("INSERT INTO public.employee_users (id) VALUES ($1)", [employeeId]);
    await pg.exec(fs.readFileSync(path.join(__dirname, "../sql/create_influencer_tables.sql"), "utf8"));

    // Only these three named RPCs and a parameterized follow-up INSERT are
    // supported; unexpected calls cannot fall through to a live Supabase URL.
    const adapter = {
      async rpc(name, params) {
        try {
          if (name === "create_influencer_with_followup") {
            const rows = await pg.query("SELECT public.create_influencer_with_followup($1::jsonb, $2::jsonb) AS data", [JSON.stringify(params.p_profile), params.p_followup ? JSON.stringify(params.p_followup) : null]);
            return { data: rows.rows[0].data, error: null };
          }
          if (name === "list_influencers_page") {
            const rows = await pg.query("SELECT public.list_influencers_page($1, $2) AS data", [params.p_offset, params.p_limit]);
            return { data: rows.rows[0].data, error: null };
          }
          if (name === "list_influencer_followups_page") {
            const rows = await pg.query("SELECT public.list_influencer_followups_page($1::uuid, $2, $3) AS data", [params.p_influencer_id, params.p_offset, params.p_limit]);
            return { data: rows.rows[0].data, error: null };
          }
          throw new Error(`Unexpected RPC: ${name}`);
        } catch (error) { return { data: null, error }; }
      },
      from(table) {
        if (table === "employee_users") return {
          select() { return this; },
          eq(key, value) { this[key] = value; return this; },
          async maybeSingle() {
            const found = await pg.query("SELECT id FROM public.employee_users WHERE id=$1 AND is_active=$2", [this.id, this.is_active]);
            return { data: found.rows[0] || null, error: null };
          }
        };
        if (table !== "influencer_followups") throw new Error(`Unexpected table: ${table}`);
        return {
          insert(payload) { this.payload = payload; return this; },
          select() { return this; },
          async single() {
            try {
              const p = this.payload;
              const result = await pg.query(`INSERT INTO public.influencer_followups
                (influencer_id, topic_discussed, quoted_price, discussion_notes, contacted_at, next_followup_at, status)
                VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING id, influencer_id, created_at`, [
                p.influencer_id, p.topic_discussed, p.quoted_price, p.discussion_notes,
                p.contacted_at, p.next_followup_at, p.status
              ]);
              return { data: result.rows[0], error: null };
            } catch (error) { return { data: null, error }; }
          }
        };
      }
    };
    require("@supabase/supabase-js").createClient = () => adapter;
    require("../services/authCore").loadEmployeeById = async id => id === employeeId
      ? { id, employee_name: "Isolated staff", user_role: "NON_ADMIN", instagram_creator_access: true, is_active: true } : null;
    const app = require("../server");
    const server = http.createServer(app);
    await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
    try {
      const base = `http://127.0.0.1:${server.address().port}`;
      const headers = { Cookie: `glasafe_auth=${jwt.sign({ id: employeeId }, process.env.JWT_SECRET)}`, Origin: base, "Content-Type": "application/json" };
      const profile = { name: "Aanya", instagram_username: "AANYA", followers_count: "9007199254740993", previously_worked: false, assigned_team_member_id: employeeId };
      const first = { topic_discussed: "Launch", quoted_price: "12500.50", status: "pending" };
      const saved = await fetch(`${base}/api/influencers`, { method: "POST", headers, body: JSON.stringify({ profile, followup: first }) });
      assert.equal(saved.status, 201, await saved.text());
      // Fetch again because response bodies can only be consumed once.
      const list = await fetch(`${base}/api/influencers`, { headers });
      assert.equal(list.status, 200);
      const page = await list.json();
      assert.equal(page.data[0].followers_count, "9007199254740993");
      const id = page.data[0].id;
      const updated = await fetch(`${base}/api/influencers/${id}/followups`, { method: "POST", headers, body: JSON.stringify({ topic_discussed: "Counteroffer", quoted_price: "11000.00" }) });
      assert.equal(updated.status, 201);
      const history = await fetch(`${base}/api/influencers/${id}/followups`, { headers });
      assert.equal(history.status, 200);
      const entries = await history.json();
      assert.deepEqual(entries.data.map(entry => entry.quoted_price), ["11000.00", "12500.50"]);
      const bad = await fetch(`${base}/api/influencers`, { method: "POST", headers, body: JSON.stringify({ profile: { ...profile, instagram_username: "other", assigned_team_member_id: "00000000-0000-4000-8000-000000000099" } }) });
      assert.equal(bad.status, 400);
      const count = await pg.query("SELECT count(*)::int AS total FROM public.influencers");
      assert.equal(count.rows[0].total, 1);
    } finally { await new Promise(resolve => server.close(resolve)); }
  } finally { await pg.close(); }
});
