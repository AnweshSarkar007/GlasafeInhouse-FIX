const test = require("node:test");
const assert = require("node:assert/strict");

const {
  buildAssignmentKey,
  dedupeAssignments,
  normalizeAgentName
} = require("../services/kwikengageAssignments");

test("normalizes agent whitespace and case for assignment identity", () => {
  assert.equal(normalizeAgentName(" Jasdeep  Singh "), "jasdeep singh");
});

test("keeps transferred assignments for the same ticket", () => {
  const rows = [
    { ticket_id: "T-1", agent_name: "Saptarishi Dutta", first_assigned_at: "2026-09-12T09:25:50.000Z" },
    { ticket_id: "T-1", agent_name: "Sagnik Das", first_assigned_at: "2026-09-12T11:08:00.000Z" },
    { ticket_id: "T-1", agent_name: "Rimi Banerjee", first_assigned_at: "2026-09-12T12:58:18.000Z" }
  ];

  const deduped = dedupeAssignments(rows);
  assert.equal(deduped.length, 3);
  assert.deepEqual(
    deduped.map(row => row.agent_name),
    ["Saptarishi Dutta", "Sagnik Das", "Rimi Banerjee"]
  );
});

test("deduplicates an exact repeated assignment row", () => {
  const row = {
    ticket_id: "T-2",
    agent_name: "Rimi Banerjee",
    first_assigned_at: "2026-09-12T12:58:18.000Z"
  };

  const deduped = dedupeAssignments([row, { ...row, frt_seconds: 14 }]);
  assert.equal(deduped.length, 1);
  assert.equal(deduped[0].frt_seconds, 14);
  assert.equal(
    deduped[0].assignment_key,
    buildAssignmentKey(row)
  );
});
