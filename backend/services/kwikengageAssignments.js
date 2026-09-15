const crypto = require("crypto");

function normalizeAgentName(value) {
  return String(value || "")
    .trim()
    .replace(/\s+/g, " ")
    .toLowerCase();
}

function buildAssignmentKey(input = {}) {
  const ticketId = input.ticketId ?? input.ticket_id;
  const agentName = input.agentName ?? input.agent_name;
  const firstAssignedAt = input.firstAssignedAt ?? input.first_assigned_at;
  const ticketCreatedAt = input.ticketCreatedAt ?? input.ticket_created_at;
  const normalizedTicketId = String(ticketId || "").trim();
  if (!normalizedTicketId) return null;
  const assignedAt = String(
    firstAssignedAt || ticketCreatedAt || ""
  ).trim();
  const raw = [
    normalizedTicketId,
    normalizeAgentName(agentName),
    assignedAt
  ].join("|");

  return crypto.createHash("sha256").update(raw).digest("hex");
}

function dedupeAssignments(rows) {
  const byKey = new Map();

  for (const row of rows || []) {
    const assignmentKey = row.assignment_key || buildAssignmentKey(row);
    if (!assignmentKey) continue;
    byKey.set(assignmentKey, { ...row, assignment_key: assignmentKey });
  }

  return [...byKey.values()];
}

module.exports = {
  normalizeAgentName,
  buildAssignmentKey,
  dedupeAssignments
};
