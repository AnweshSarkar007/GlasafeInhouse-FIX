const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const enginePath = process.env.INFLUENCER_PGLITE_PATH;

test("the two influencer tables retain profile details and follow-up history without a quotation table", { skip: !enginePath && "Set INFLUENCER_PGLITE_PATH to run against isolated PostgreSQL" }, async () => {
  const { PGlite } = require(enginePath);
  const db = new PGlite();
  const employeeId = "00000000-0000-4000-8000-000000000001";
  try {
    await db.exec("CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role BYPASSRLS; CREATE TABLE public.employee_users (id uuid PRIMARY KEY);");
    await db.exec("ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT ALL ON TABLES TO service_role");
    await db.query("INSERT INTO public.employee_users (id) VALUES ($1)", [employeeId]);
    const sql = fs.readFileSync(path.join(__dirname, "../sql/create_influencer_tables.sql"), "utf8");
    await db.exec(sql);

    const tables = await db.query("SELECT tablename FROM pg_tables WHERE schemaname='public' AND tablename LIKE 'influencer%' ORDER BY tablename");
    assert.deepEqual(tables.rows.map(row => row.tablename), ["influencer_followups", "influencers"]);

    const profile = await db.query(`INSERT INTO public.influencers
      (name, instagram_username, instagram_profile_url, contact_number, email, city,
       content_categories, content_language, previously_worked, assigned_team_member_id,
       followers_count, highest_reel_views, audience_location)
      VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13)
      RETURNING id, followers_count, previously_worked`, [
      "Aarohi Mehta", "aarohi.mehta_21", "https://www.instagram.com/aarohi.mehta_21/",
      "9876543210", "aarohi@example.com", "Mumbai", ["Food", "Lifestyle"], "Hindi",
      false, employeeId, "150000", "420000", "India"
    ]);
    assert.equal(String(profile.rows[0].followers_count), "150000");
    assert.equal(profile.rows[0].previously_worked, false);
    const influencerId = profile.rows[0].id;

    await db.query(`INSERT INTO public.influencer_followups
      (influencer_id, topic_discussed, quoted_price, discussion_notes, next_followup_at, status)
      VALUES ($1, $2, $3, $4, $5, $6)`, [influencerId, "1 Reel + 2 Stories", "25000.00", "First quote", "2027-01-01T12:00:00Z", "pending"]);
    await db.query(`INSERT INTO public.influencer_followups
      (influencer_id, topic_discussed, quoted_price, discussion_notes, contacted_at, status)
      VALUES ($1, $2, $3, $4, $5, $6)`, [influencerId, "Counteroffer", "22000.00", "Discussed by phone", "2026-10-21T12:00:00Z", "completed"]);
    const history = await db.query("SELECT quoted_price, status FROM public.influencer_followups WHERE influencer_id=$1 ORDER BY created_at, id", [influencerId]);
    assert.equal(history.rows.length, 2);
    assert.deepEqual(history.rows.map(row => Number(row.quoted_price)).sort(), [22000, 25000]);

    await assert.rejects(() => db.query("INSERT INTO public.influencers (name, instagram_username, followers_count, previously_worked) VALUES ('Other', 'AAROHI.MEHTA_21', 1, true)"), /duplicate key/);
    await assert.rejects(() => db.query("INSERT INTO public.influencers (name, instagram_username, followers_count, previously_worked) VALUES ('Padded', '  aarohi.mehta_21  ', 1, true)"), /duplicate key/);
    await assert.rejects(() => db.query("INSERT INTO public.influencers (name, instagram_username, followers_count, previously_worked) VALUES ('Other', 'other', -1, true)"), /check constraint/);
    await assert.rejects(() => db.query("INSERT INTO public.influencer_followups (influencer_id, topic_discussed, quoted_price, status) VALUES ('00000000-0000-4000-8000-000000000002', 'Unknown', 100, 'completed')"), /foreign key/);
    await assert.rejects(() => db.query("INSERT INTO public.influencer_followups (influencer_id, topic_discussed, quoted_price, status) VALUES ($1, 'Invalid', -100, 'completed')", [influencerId]), /check constraint/);
    const createSql = "SELECT public.create_influencer_with_followup($1::jsonb, $2::jsonb) AS saved";
    const draft = {
      name: "Second Creator", instagram_username: "second.creator", previously_worked: false,
      followers_count: "9007199254740993", content_categories: ["Lifestyle"]
    };
    const firstCall = { topic_discussed: "Reel", quoted_price: "1500.50", status: "pending" };
    const created = await db.query(createSql, [JSON.stringify(draft), JSON.stringify(firstCall)]);
    assert.equal(created.rows[0].saved.profile.instagram_username, "second.creator");
    assert.equal(created.rows[0].saved.profile.followers_count, "9007199254740993");
    assert.equal(created.rows[0].saved.followup.topic_discussed, "Reel");
    assert.equal(created.rows[0].saved.followup.quoted_price, "1500.50");
    const listing = await db.query("SELECT public.list_influencers_page(0, 1) AS page");
    assert.equal(listing.rows[0].page.data[0].followers_count, "9007199254740993");
    assert.equal(listing.rows[0].page.total, 2);
    assert.equal(listing.rows[0].page.hasMore, true);
    const activity = await db.query("SELECT public.list_influencer_followups_page($1::uuid, 0, 50) AS page", [created.rows[0].saved.profile.id]);
    assert.equal(activity.rows[0].page.data[0].quoted_price, "1500.50");
    const storedCount = await db.query("SELECT count(*)::int AS total FROM public.influencers");
    assert.equal(storedCount.rows[0].total, 2);
    await assert.rejects(() => db.query(createSql, [
      JSON.stringify({ ...draft, instagram_username: "should_rollback" }),
      JSON.stringify({ ...firstCall, quoted_price: "-1" })
    ]), /check constraint/);
    const afterFailure = await db.query("SELECT count(*)::int AS total FROM public.influencers WHERE instagram_username='should_rollback'");
    assert.equal(afterFailure.rows[0].total, 0, "an invalid first follow-up must roll back its creator too");
    await db.exec("SET ROLE authenticated");
    await assert.rejects(() => db.query("SELECT * FROM public.influencers"), /permission denied/);
    await assert.rejects(() => db.query(createSql, [JSON.stringify(draft), null]), /permission denied/);
    await assert.rejects(() => db.query("SELECT public.list_influencers_page(0, 50)"), /permission denied/);
    await db.exec("RESET ROLE");
    await db.exec("SET ROLE anon");
    await assert.rejects(() => db.query("SELECT * FROM public.influencer_followups"), /permission denied/);
    await assert.rejects(() => db.query(createSql, [JSON.stringify(draft), null]), /permission denied/);
    await db.exec("RESET ROLE");
    await db.exec("SET ROLE service_role");
    const byService = await db.query(createSql, [JSON.stringify({ ...draft, instagram_username: "service.creator" }), null]);
    assert.equal(byService.rows[0].saved.profile.instagram_username, "service.creator");
    assert.equal(byService.rows[0].saved.followup, null);
    await assert.rejects(() => db.query("DELETE FROM public.influencers WHERE instagram_username='service.creator'"), /permission denied/);
    await assert.rejects(() => db.query("TRUNCATE public.influencers"), /permission denied/);
    await db.exec("RESET ROLE");
  } finally {
    await db.close();
  }
});
