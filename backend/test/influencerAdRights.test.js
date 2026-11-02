const test = require('node:test');
const assert = require('node:assert/strict');
const { prepareAdRightsInvoices, updateCreatorPayment, getCreatorAdRightsInvoice } = require('../services/influencerCore');
const id = '00000000-0000-4000-8000-000000000001';
const other = '00000000-0000-4000-8000-000000000002';
const upload = { path: 'creator-ad-rights-invoices/random.pdf', file_name: 'invoice.pdf', content_type: 'application/pdf' };
const initial = () => ({ id, execution_saved_at: 'saved', execution_contract_path: 'contract', payment_invoice_path: 'general', payment_ad_rights: null, payment_ad_rights_invoices: [] });
function input(row, entries) { return { ad_rights_invoice_version: '1', ad_rights_entries: JSON.stringify(entries), ad_rights_baseline: JSON.stringify({ amounts: row.payment_ad_rights, invoices: row.payment_ad_rights_invoices }) }; }
const entry = (entry_id = id) => ({ entry_id, rate: '12.50', months: '2' });
function database(row, mode) {
  const filters = [];
  return { filters, from() {
    let patch;
    const conditions = [];
    return {
      select() { return this; }, update(value) { patch = value; return this; },
      eq(key, value) { conditions.push([key, value]); if (patch) filters.push(['eq', key, value]); return this; },
      is(key, value) { conditions.push([key, value]); if (patch) filters.push(['is', key, value]); return this; },
      async maybeSingle() {
        if (!patch) return { data: structuredClone(row) };
        if (mode === 'timeout') throw new Error('timeout after possible commit');
        if (mode === 'conflict' || conditions.some(([key, value]) => key.endsWith('invoices') ? JSON.stringify(row[key]) !== value && !(row[key] == null && value === null) : (row[key] ?? null) !== value)) return { data: null };
        Object.assign(row, patch);
        return { data: structuredClone(row) };
      }
    };
  } };
}
test('new rows require uploads; forged body metadata and foreign retained IDs cannot attach files', () => {
  const row = initial();
  assert.throws(() => prepareAdRightsInvoices(input(row, [{ ...entry(), invoice_path: 'foreign' }]), row), /invoice is required/);
  const result = prepareAdRightsInvoices(input(row, [entry()]), row, { [id]: upload });
  assert.deepEqual(result.invoices[0], { entry_id: id, rate: '12.5', months: '2', invoice_path: upload.path, file_name: upload.file_name, content_type: upload.content_type });
  assert.throws(() => prepareAdRightsInvoices(input(row, [entry(), entry()]), row, { [id]: upload }), /Duplicate/);
  assert.throws(() => prepareAdRightsInvoices(input(row, [entry()]), row, { [id]: upload, [other]: upload }), /no matching/);
});
test('legacy index supports amount edits, null invoices, and rejects duplicate/out-of-range references', () => {
  const row = { ...initial(), payment_ad_rights: '100*2=200' };
  const legacy = { ...entry(), legacy_index: 0 };
  const result = prepareAdRightsInvoices(input(row, [legacy]), row);
  assert.equal(result.invoices[0].invoice_path, null);
  assert.equal(result.invoices[0].rate, '12.5');
  assert.throws(() => prepareAdRightsInvoices(input(row, [{ ...legacy, legacy_index: 1 }]), row), /legacy_index/);
  assert.throws(() => prepareAdRightsInvoices(input(row, [legacy, { ...legacy, entry_id: other }]), row), /legacy_index/);
});
test('atomic save returns ordered flat metadata, preserves general invoice and uses JSONB equality plus NULL amounts', async () => {
  const row = initial(); const db = database(row);
  const saved = await updateCreatorPayment(db, id, input(row, [entry(other), entry()]), { [id]: upload, [other]: { ...upload, path: 'second' } });
  assert.equal(saved.payment_invoice_path, 'general');
  assert.equal(saved.payment_ad_rights, '12.50*2=25;12.50*2=25');
  assert.deepEqual(saved.payment_ad_rights_invoices.map(x => x.entry_id), [other, id]);
  assert.ok(db.filters.some(x => x[0] === 'eq' && x[1] === 'payment_ad_rights_invoices' && x[2] === '[]'));
  assert.ok(db.filters.some(x => x[0] === 'is' && x[1] === 'payment_ad_rights'));
  const retained = await updateCreatorPayment(db, id, input(row, [entry()]));
  assert.equal(retained.payment_ad_rights_invoices[0].invoice_path, upload.path);
  await assert.rejects(updateCreatorPayment(db, id, { ad_rights_entries: '[]' }), /Reload Payment/);
  assert.equal((await getCreatorAdRightsInvoice(db, id, id)).path, upload.path);
  await assert.rejects(getCreatorAdRightsInvoice(db, id, other), /not found/);
});
test('baseline conflicts and racing updates reject; uncertain outcomes never authorize cleanup', async () => {
  const row = initial(); const stale = input(row, [entry()]); row.payment_ad_rights = '1*1=1';
  await assert.rejects(updateCreatorPayment(database(row), id, stale, { [id]: upload }), /changed/);
  for (const mode of ['conflict', 'timeout']) {
    const outcome = {};
    await assert.rejects(updateCreatorPayment(database(row, mode), id, input(row, [entry()]), { [id]: upload }, outcome));
    assert.equal(outcome.cleanupSafe, mode === 'conflict');
  }
});
test('metadata bound protects future CAS URLs; NULL metadata accepts empty baseline', () => {
  const row = { ...initial(), payment_ad_rights_invoices: null };
  const value = input({ ...row, payment_ad_rights_invoices: [] }, [entry()]);
  assert.equal(prepareAdRightsInvoices(value, row, { [id]: upload }).invoices.length, 1);
  assert.throws(() => prepareAdRightsInvoices(value, row, { [id]: { ...upload, file_name: 'x'.repeat(6500) } }), /save limit/);
});
