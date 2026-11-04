#!/usr/bin/env node

// One-time operator import for the legacy creator CSV.
// Default mode is dry-run. Use --commit to write to Supabase.

const fs = require("node:fs");
const path = require("node:path");
const csv = require("csv-parser");
const dotenv = require("dotenv");
const { createClient } = require("@supabase/supabase-js");

const projectRoot = path.join(__dirname, "..", "..");
dotenv.config({
  path: fs.existsSync(path.join(projectRoot, ".env"))
    ? path.join(projectRoot, ".env")
    : path.join(__dirname, "..", ".env")
});

const DEFAULT_INPUT = "C:\\Users\\anwes\\Downloads\\Influencer Followup History - influencer_import_template.csv";
const ASSIGNED_TEAM_MEMBER_ID = "6b459695-2df0-4271-b8d7-61de68550860";
const BATCH_SIZE = 25;

function usage() {
  console.log(`Usage:\n  node scripts/import-influencer-csv.js [--file <csv>] [--commit]\n\nDefault mode validates and prints a dry-run summary. --commit writes to Supabase.`);
}

function parseArgs(argv) {
  const args = { file: DEFAULT_INPUT, commit: false };
  for (let i = 2; i < argv.length; i += 1) {
    if (argv[i] === "--commit") args.commit = true;
    else if (argv[i] === "--file") args.file = argv[++i];
    else if (argv[i] === "--help" || argv[i] === "-h") {
      usage();
      process.exit(0);
    } else {
      throw new Error(`Unknown argument: ${argv[i]}`);
    }
  }
  return args;
}

function text(value) {
  if (value === undefined || value === null) return null;
  const result = String(value).replace(/^\uFEFF/, "").trim();
  if (!result || result === "-" || result === "—") return null;
  return result;
}

function number(value, field, rowNumber, { integer = false, required = false } = {}) {
  const raw = text(value);
  if (raw === null) {
    if (required) throw new Error(`CSV row ${rowNumber}: ${field} is required`);
    return null;
  }
  const parsed = Number(raw.replace(/,/g, ""));
  if (!Number.isFinite(parsed) || (integer && !Number.isInteger(parsed))) {
    throw new Error(`CSV row ${rowNumber}: ${field} must be ${integer ? "an integer" : "numeric"}`);
  }
  if (parsed < 0) throw new Error(`CSV row ${rowNumber}: ${field} cannot be negative`);
  return parsed;
}

function dateOnly(value, field, rowNumber) {
  const raw = text(value);
  if (raw === null) return null;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(raw)) {
    throw new Error(`CSV row ${rowNumber}: ${field} must be YYYY-MM-DD`);
  }
  const date = new Date(`${raw}T00:00:00.000Z`);
  if (Number.isNaN(date.getTime()) || date.toISOString().slice(0, 10) !== raw) {
    throw new Error(`CSV row ${rowNumber}: ${field} is not a valid date`);
  }
  return raw;
}

function booleanValue(value, field, rowNumber, required = false) {
  const raw = text(value);
  if (raw === null) {
    if (required) throw new Error(`CSV row ${rowNumber}: ${field} is required`);
    return null;
  }
  if (/^(yes|true|1)$/i.test(raw)) return true;
  if (/^(no|false|0)$/i.test(raw)) return false;
  throw new Error(`CSV row ${rowNumber}: ${field} must be Yes or No`);
}

function categories(value) {
  const raw = text(value);
  if (!raw) return [];
  return raw
    .split(/[;,]/)
    .map(item => item.trim())
    .filter(Boolean);
}

function parseProductLine(line) {
  let value = line.trim().replace(/^[-•]\s*/, "");
  value = value.replace(/\s*\([^)]*\)\s*$/, "").trim();
  if (!value) return { product: null, issue: null };
  if (/^(all|same|above)\b/i.test(value)) return { product: null, issue: null };
  if (/^[A-Za-z][A-Za-z ]*-$/.test(value)) return { product: null, issue: null };

  const patterns = [
    [/^(\d+)\s*(?:sets?\s*)?[x×]\s*(.+)$/i, "prefix_x"],
    [/^(.+?)\s*[x×]\s*(\d+)$/i, "suffix_x"],
    [/^(.+?)\s*-\s*(\d+)$/i, "suffix_dash"],
    [/^(\d+)\s+(.+)$/i, "prefix_number"],
    [/^(.+?)\s+(\d+)$/i, "suffix_number"]
  ];

  for (const [pattern, style] of patterns) {
    const match = value.match(pattern);
    if (!match) continue;
    const quantity = Number(style.startsWith("prefix") ? match[1] : match[2]);
    const name = String(style.startsWith("prefix") ? match[2] : match[1]).trim();
    if (style === "prefix_number" && /^(ml|l|g|gm|kg|cm|mm)\b/i.test(name)) {
      return { product: null, issue: "Could not separate quantity from product size" };
    }
    if (!name || !Number.isInteger(quantity) || quantity < 1) {
      return { product: null, issue: "Invalid product name or quantity" };
    }
    return { product: { component_name: name, quantity }, issue: null };
  }

  return { product: null, issue: "Could not identify product quantity" };
}

function products(value, rowNumber, review) {
  const raw = text(value);
  if (!raw) return [];
  const byName = new Map();
  let rowIssueCount = 0;
  for (const line of raw.split(/\r?\n/)) {
    if (!line.trim()) continue;
    const parsed = parseProductLine(line);
    if (parsed.issue) {
      review.push({ row: rowNumber, issue: parsed.issue, raw: line.trim() });
      rowIssueCount += 1;
      continue;
    }
    if (!parsed.product) continue;
    const key = parsed.product.component_name.toLocaleLowerCase();
    const current = byName.get(key);
    byName.set(key, {
      component_name: current?.component_name || parsed.product.component_name,
      quantity: (current?.quantity || 0) + parsed.product.quantity
    });
  }
  if (rowIssueCount > 0) return [];
  return [...byName.values()];
}

function buildFirstQuote(row, rowNumber) {
  const videoTotal = number(row.video_total, "video_total", rowNumber);
  return {
    videos: [{
      video_number: 1,
      video_cost: videoTotal === null ? null : videoTotal.toFixed(2),
      ad_rights_months: null,
      ad_rights_amount: null
    }],
    ad_rights: []
  };
}

function mapRow(row, rowNumber, review) {
  const username = text(row.instagram_username)?.replace(/^@/, "").toLowerCase();
  if (!username || !/^[a-z0-9._]{1,30}$/.test(username)) {
    throw new Error(`CSV row ${rowNumber}: invalid instagram_username`);
  }

  const profileUrl = text(row.instagram_profile_url);
  if (profileUrl) {
    let parsed;
    try { parsed = new URL(profileUrl); } catch { throw new Error(`CSV row ${rowNumber}: invalid instagram_profile_url`); }
    if (parsed.protocol !== "https:" || !["instagram.com", "www.instagram.com"].includes(parsed.hostname)) {
      throw new Error(`CSV row ${rowNumber}: instagram_profile_url must be an HTTPS instagram.com URL`);
    }
  }

  const email = text(row.email);
  if (email && !/^\S+@\S+\.\S+$/.test(email)) throw new Error(`CSV row ${rowNumber}: invalid email`);
  const managerEmail = text(row.manager_email);
  if (managerEmail && !/^\S+@\S+\.\S+$/.test(managerEmail)) throw new Error(`CSV row ${rowNumber}: invalid manager_email`);

  const executionReview = [];
  const executionProducts = products(row.execution_products, rowNumber, executionReview);
  review.push(...executionReview);

  const videoTotal = number(row.video_total, "video_total", rowNumber);
  const adRightsTotal = number(row.ad_rights_total, "ad_rights_total", rowNumber);
  const quotation = number(row.quotation, "quotation", rowNumber);
  const negotiatedRate = number(row.negotiated_rate, "negotiated_rate", rowNumber);

  return {
    name: text(row.name) || `Unnamed creator row ${rowNumber}`,
    instagram_profile_url: profileUrl,
    instagram_username: username,
    contact_number: text(row.contact_number),
    email,
    manager_contact_number: text(row.manager_contact_number),
    manager_email: managerEmail,
    city: text(row.city),
    content_categories: categories(row.content_categories),
    content_language: text(row.content_language),
    previously_worked: booleanValue(row.previously_worked, "previously_worked", rowNumber, true),
    assigned_team_member_id: ASSIGNED_TEAM_MEMBER_ID,
    followers_count: number(row.followers_count, "followers_count", rowNumber, { integer: true, required: true }),
    total_amount_spent: number(row.total_amount_spent, "total_amount_spent", rowNumber),
    ads_running_currently: number(row.ads_running_currently, "ads_running_currently", rowNumber, { integer: true }),
    active_ad_link: text(row.active_ad_link),
    active_time: text(row.active_time),
    approach_concept_idea: text(row.approach_concept_idea),
    approach_date: dateOnly(row.approach_date, "approach_date", rowNumber),
    approach_completed: false,
    first_quote: buildFirstQuote(row, rowNumber),
    video_total: videoTotal === null ? null : videoTotal.toFixed(2),
    ad_rights_total: adRightsTotal === null ? null : adRightsTotal.toFixed(2),
    quotation: quotation === null ? null : quotation.toFixed(2),
    negotiated_rate: negotiatedRate === null ? null : negotiatedRate.toFixed(2),
    negotiation_rounds: [],
    negotiation_completed: false,
    payment_available: false,
    execution_products: executionProducts,
    execution_link: text(row.execution_link),
    execution_date: dateOnly(row.execution_date, "execution_date", rowNumber),
    execution_product_cost: number(row.execution_product_cost, "execution_product_cost", rowNumber),
    execution_total_cost: number(row.execution_total_cost, "execution_total_cost", rowNumber),
    approach_communication_files: [],
    payment_ad_rights_invoices: []
  };
}

function readCsv(filePath) {
  return new Promise((resolve, reject) => {
    const rows = [];
    fs.createReadStream(filePath)
      .pipe(csv())
      .on("data", row => rows.push(row))
      .on("end", () => resolve(rows))
      .on("error", reject);
  });
}

async function main() {
  const args = parseArgs(process.argv);
  if (!fs.existsSync(args.file)) throw new Error(`CSV file not found: ${args.file}`);
  if (!process.env.SUPABASE_URL || !process.env.SUPABASE_SERVICE_ROLE_KEY) throw new Error("Supabase environment variables are missing");

  const sourceRows = await readCsv(args.file);
  const review = [];
  const mapped = sourceRows.map((row, index) => mapRow(row, index + 2, review));
  const usernames = new Set(mapped.map(row => row.instagram_username));

  console.log(JSON.stringify({
    mode: args.commit ? "commit" : "dry-run",
    file: args.file,
    rows: mapped.length,
    unique_usernames: usernames.size,
    repeat_rows: mapped.length - usernames.size,
    product_review_items: review.length,
    blank_execution_products: mapped.filter(row => row.execution_products.length === 0).length,
    blank_execution_dates: mapped.filter(row => !row.execution_date).length,
    payment_fields_written: false,
    assigned_team_member_id: ASSIGNED_TEAM_MEMBER_ID
  }, null, 2));

  if (review.length) {
    console.log("Product review items:");
    for (const item of review.slice(0, 20)) console.log(`  row ${item.row}: ${item.issue}: ${item.raw}`);
    if (review.length > 20) console.log(`  ... ${review.length - 20} more`);
  }
  if (!args.commit) return;

  const db = createClient(process.env.SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY);
  const countResult = await db.from("influencers").select("id", { count: "exact", head: true });
  if (countResult.error) throw countResult.error;
  if ((countResult.count || 0) !== 0) {
    throw new Error(`Refusing to import: influencers already contains ${countResult.count} rows. This importer is guarded for the empty-table import.`);
  }

  const assignee = await db.from("employee_users").select("id, employee_name, is_active").eq("id", ASSIGNED_TEAM_MEMBER_ID).maybeSingle();
  if (assignee.error) throw assignee.error;
  if (!assignee.data || !assignee.data.is_active) throw new Error("Assigned employee UUID is not an active employee");

  const insertedIds = [];
  try {
    for (let offset = 0; offset < mapped.length; offset += BATCH_SIZE) {
      const batch = mapped.slice(offset, offset + BATCH_SIZE);
      const result = await db.from("influencers").insert(batch).select("id, instagram_username");
      if (result.error) throw result.error;
      insertedIds.push(...(result.data || []).map(row => row.id));
      console.log(`Inserted ${Math.min(offset + batch.length, mapped.length)} / ${mapped.length}`);
    }
  } catch (error) {
    if (insertedIds.length) {
      const cleanup = await db.from("influencers").delete().in("id", insertedIds);
      if (cleanup.error) console.error(`Cleanup failed after import error: ${cleanup.error.message}`);
    }
    throw error;
  }

  const verify = await db.from("influencers").select("id, instagram_username, assigned_team_member_id", { count: "exact" });
  if (verify.error) throw verify.error;
  const importedIds = new Set(insertedIds);
  const verifiedRows = (verify.data || []).filter(row => importedIds.has(row.id));
  const assignmentMismatch = verifiedRows.filter(row => row.assigned_team_member_id !== ASSIGNED_TEAM_MEMBER_ID);
  if (verifiedRows.length !== mapped.length || assignmentMismatch.length) {
    throw new Error(`Verification failed: expected ${mapped.length} inserted rows, found ${verifiedRows.length}; assignment mismatches: ${assignmentMismatch.length}`);
  }
  console.log(JSON.stringify({ imported: verifiedRows.length, verified: true, followups_created: 0 }, null, 2));
}

main().catch(error => {
  console.error(`Import failed: ${error.message}`);
  process.exitCode = 1;
});
