const path = require("path");
require("dotenv").config({
  path: require("fs").existsSync(path.join(__dirname, "..", ".env"))
    ? path.join(__dirname, "..", ".env")
    : path.join(__dirname, "..", "..", ".env")
});

const readline = require("readline");
const bcrypt = require("bcryptjs");
const { createClient } = require("@supabase/supabase-js");

const supabase = createClient(
  process.env.SUPABASE_URL,
  process.env.SUPABASE_SERVICE_ROLE_KEY
);

const rl = readline.createInterface({
  input: process.stdin,
  output: process.stdout
});

function ask(question) {
  return new Promise(resolve => rl.question(question, answer => resolve(answer.trim())));
}

function normalizeEmail(email) {
  return String(email || "").trim().toLowerCase();
}

function toBool(value, fallback = false) {
  const text = String(value || "").trim().toLowerCase();
  if (!text) return fallback;
  return ["y", "yes", "true", "1"].includes(text);
}

function parseTagList(value) {
  const tags = [];
  for (const raw of String(value || "").split(",")) {
    const tag = raw.trim();
    if (!tag) continue;
    if (!tags.some(existing => existing.toLowerCase() === tag.toLowerCase())) {
      tags.push(tag);
    }
    if (tags.length > 5) throw new Error("Each agent can have at most 5 report tags");
  }
  return tags.length ? tags : null;
}

async function findByEmail(email) {
  const { data, error } = await supabase
    .from("employee_users")
    .select("id, email, employee_name")
    .eq("email", normalizeEmail(email))
    .maybeSingle();

  if (error) throw error;
  return data;
}

async function createUser() {
  const employee_name = await ask("Employee name: ");
  const email = normalizeEmail(await ask("Email: "));
  const password = await ask("Password (min 8 chars): ");
  const designation = await ask("Designation: ");
  const user_role = (await ask("Role (ADMIN/CS/OPS): ")).toUpperCase();
  const upload_portal_access = toBool(await ask("Upload portal access? (yes/no): "));
  const workspace_permission = (await ask("Workspace permission (VIEW/EDIT): ")).toUpperCase();
  const report_permission = (await ask("Report permission (VIEW/FULL): ")).toUpperCase();
  const cod_report_tags = parseTagList(await ask("COD report tags (comma-separated, max 5): "));
  const abc_report_tags = parseTagList(await ask("ABC report tags (comma-separated, max 5): "));
  const user_management_access = toBool(await ask("User management access? (yes/no): "));
  const remark_delete_access = toBool(await ask("Remark delete access? (yes/no): "));
  const is_active = toBool(await ask("Active? (yes/no, default yes): "), true);

  if (password.length < 8) throw new Error("Password must be at least 8 characters");
  if (!["ADMIN", "CS", "OPS"].includes(user_role)) throw new Error("Invalid role");
  if (!["VIEW", "EDIT"].includes(workspace_permission)) throw new Error("Invalid workspace permission");
  if (!["VIEW", "FULL"].includes(report_permission)) throw new Error("Invalid report permission");

  const existing = await findByEmail(email);
  if (existing) throw new Error("Email already exists");

  const password_hash = await bcrypt.hash(password, 12);
  const { error } = await supabase.from("employee_users").insert({
    employee_name,
    email,
    password_hash,
    designation,
    user_role,
    upload_portal_access,
    workspace_permission,
    report_permission,
    cod_report_tags,
    abc_report_tags,
    user_management_access,
    remark_delete_access,
    is_active
  });

  if (error) throw error;
  console.log("Employee created.");
}

async function resetPassword() {
  const email = normalizeEmail(await ask("Employee email: "));
  const password = await ask("New password (min 8 chars): ");
  if (password.length < 8) throw new Error("Password must be at least 8 characters");

  const employee = await findByEmail(email);
  if (!employee) throw new Error("Employee not found");

  const password_hash = await bcrypt.hash(password, 12);
  const { error } = await supabase
    .from("employee_users")
    .update({ password_hash, updated_at: new Date().toISOString() })
    .eq("id", employee.id);

  if (error) throw error;
  console.log("Password reset.");
}

async function setActive(is_active) {
  const email = normalizeEmail(await ask("Employee email: "));
  const employee = await findByEmail(email);
  if (!employee) throw new Error("Employee not found");

  const { error } = await supabase
    .from("employee_users")
    .update({ is_active, updated_at: new Date().toISOString() })
    .eq("id", employee.id);

  if (error) throw error;
  console.log(is_active ? "Employee activated." : "Employee deactivated.");
}

async function main() {
  const command = process.argv[2];
  try {
    if (command === "create") await createUser();
    else if (command === "reset-password") await resetPassword();
    else if (command === "activate") await setActive(true);
    else if (command === "deactivate") await setActive(false);
    else {
      console.log("Usage:");
      console.log("  node scripts/manage-user.js create");
      console.log("  node scripts/manage-user.js reset-password");
      console.log("  node scripts/manage-user.js activate");
      console.log("  node scripts/manage-user.js deactivate");
    }
  } catch (err) {
    console.error(err.message);
    process.exitCode = 1;
  } finally {
    rl.close();
  }
}

main();
