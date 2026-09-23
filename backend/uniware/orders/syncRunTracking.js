const { createClient } = require("@supabase/supabase-js");
let client;
function db() {
  if (!client) client = createClient(process.env.SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY);
  return client;
}
async function startSyncRun(mode = "INCREMENTAL") {
  const { data, error } = await db().from("uniware_sync_runs").insert({ status: "RUNNING", mode, started_at: new Date().toISOString() }).select("id").single();
  if (error) throw new Error(`Could not start Uniware sync run: ${error.message}`);
  return data.id;
}
async function finishSyncRun(id, result = {}) {
  const status = result.status || (result.failed_orders ? (result.synced_orders ? "PARTIAL_SUCCESS" : "FAILED") : "SUCCESS");
  const { error } = await db().from("uniware_sync_runs").update({ ...result, status, finished_at: new Date().toISOString() }).eq("id", id);
  if (error) throw new Error(`Could not finish Uniware sync run: ${error.message}`);
}
async function findStaleOrActiveRun({ staleThresholdMinutes = 20 } = {}) {
  const cutoff = new Date(Date.now() - staleThresholdMinutes * 60000).toISOString();
  const { data, error } = await db().from("uniware_sync_runs").select("id,started_at").eq("status", "RUNNING").gte("started_at", cutoff).limit(1);
  if (error) throw new Error(`Could not check active Uniware sync run: ${error.message}`);
  return data?.[0] || null;
}
module.exports = { startSyncRun, finishSyncRun, findStaleOrActiveRun };
