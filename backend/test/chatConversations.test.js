const path = require("path");
// chatConversations.js pulls in services/authCore.js, which creates its
// Supabase client at require-time from process.env - it never loads .env
// itself (server.js does that for the real app). Load it here too, the same
// way services/updateMasterOrders.js does for the same reason, so this file
// doesn't depend on another test file happening to run first alphabetically.
require("dotenv").config({
  path: require("fs").existsSync(path.join(__dirname, "..", ".env"))
    ? path.join(__dirname, "..", ".env")
    : path.join(__dirname, "..", "..", ".env")
});

const test = require("node:test");
const assert = require("node:assert/strict");

const { dmKey, isConversationVisible, chatAttachmentType } = require("../services/chatConversations");

const A = "11111111-1111-1111-1111-111111111111";
const B = "22222222-2222-2222-2222-222222222222";

test("dmKey is order-independent for the same pair", () => {
  assert.equal(dmKey(A, B), dmKey(B, A));
});

test("dmKey puts the lexicographically smaller id first", () => {
  const key = dmKey(B, A);
  assert.equal(key, `${A}:${B}`);
});

test("dmKey differs for a different pair", () => {
  const C = "33333333-3333-3333-3333-333333333333";
  assert.notEqual(dmKey(A, B), dmKey(A, C));
});

test("a conversation with no hidden_at is visible", () => {
  const convo = { last_message_at: "2026-09-09T10:00:00Z" };
  assert.equal(isConversationVisible(convo, { hidden_at: null }), true);
});

test("a conversation hidden after its last message stays hidden", () => {
  const convo = { last_message_at: "2026-09-09T10:00:00Z" };
  const membership = { hidden_at: "2026-09-09T11:00:00Z" };
  assert.equal(isConversationVisible(convo, membership), false);
});

test("a new message after the hide timestamp brings the conversation back", () => {
  const convo = { last_message_at: "2026-09-09T12:00:00Z" };
  const membership = { hidden_at: "2026-09-09T11:00:00Z" };
  assert.equal(isConversationVisible(convo, membership), true);
});

test("a conversation with no last_message_at is never hidden by a stale dismissal", () => {
  const convo = { last_message_at: null };
  const membership = { hidden_at: "2026-09-09T11:00:00Z" };
  assert.equal(isConversationVisible(convo, membership), true);
});

test("a conversation with no membership row (should not happen) defaults to visible", () => {
  const convo = { last_message_at: "2026-09-09T10:00:00Z" };
  assert.equal(isConversationVisible(convo, undefined), true);
});

const XLSX = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";

test("chatAttachmentType keeps an allowed type as sent", () => {
  assert.equal(chatAttachmentType("image/png", "shot.png"), "image/png");
  assert.equal(chatAttachmentType("application/pdf", "invoice.pdf"), "application/pdf");
  assert.equal(chatAttachmentType("text/csv", "orders.csv"), "text/csv");
  assert.equal(chatAttachmentType("application/vnd.ms-excel", "orders.csv"), "application/vnd.ms-excel");
  assert.equal(chatAttachmentType(XLSX, "ndr.xlsx"), XLSX);
});

test("chatAttachmentType recovers CSV/Excel that Windows sent untyped, by extension", () => {
  assert.equal(chatAttachmentType("application/octet-stream", "ndr-list.xlsx"), XLSX);
  assert.equal(chatAttachmentType("", "Orders.XLSX"), XLSX);
  assert.equal(chatAttachmentType("text/plain", "orders.csv"), "text/csv");
  assert.equal(chatAttachmentType(undefined, "legacy.xls"), "application/vnd.ms-excel");
});

test("chatAttachmentType rejects everything else", () => {
  assert.equal(chatAttachmentType("application/vnd.openxmlformats-officedocument.wordprocessingml.document", "notes.docx"), null);
  assert.equal(chatAttachmentType("application/octet-stream", "setup.exe"), null);
  assert.equal(chatAttachmentType("text/html", "page.html"), null);
  assert.equal(chatAttachmentType("application/octet-stream", "noextension"), null);
  assert.equal(chatAttachmentType("", ""), null);
});
