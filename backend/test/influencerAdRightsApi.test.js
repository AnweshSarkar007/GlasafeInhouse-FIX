const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const jwt = require('jsonwebtoken');
process.env.SUPABASE_URL = 'http://127.0.0.1:1';
process.env.SUPABASE_SERVICE_ROLE_KEY = 'test-key';
process.env.JWT_SECRET = 'test-secret';
const id = '00000000-0000-4000-8000-000000000001';
let row, uncertain, access = true;
const uploaded = [], removed = [], signed = [];
const db = {
  storage: { from(bucket) { return {
    async upload(path, buffer, options) { uploaded.push({ bucket, path, options }); return {}; },
    async remove(paths) { removed.push(...paths.map(path => ({ bucket, path }))); return {}; },
    async createSignedUrl(path, ttl, options) { signed.push({ bucket, path, ttl, options }); return { data: { signedUrl: 'https://example.invalid/signed' } }; }
  }; } },
  from() { let patch; return {
    select() { return this; }, eq() { return this; }, is() { return this; },
    update(value) { patch = value; return this; },
    async maybeSingle() {
      if (patch) { Object.assign(row, patch); if (uncertain) throw new Error('unknown commit outcome'); }
      return { data: structuredClone(row) };
    }
  }; }
};
require('@supabase/supabase-js').createClient = () => db;
require('../services/authCore').loadEmployeeById = async () => ({ id, employee_name: 'Staff', user_role: 'NON_ADMIN', instagram_creator_access: access, is_active: true });
const app = require('../server');
const cookie = `glasafe_auth=${jwt.sign({ id }, process.env.JWT_SECRET)}`;
test('multipart AD Rights protocol, protected signed links, validation and conservative cleanup', async () => {
  const server = http.createServer(app);
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const base = `http://127.0.0.1:${server.address().port}`;
  const url = `${base}/api/influencers/${id}/payment`;
  const reset = () => { row = { id, execution_saved_at: 'saved', execution_contract_path: 'contract', payment_invoice_path: 'general', payment_ad_rights: null, payment_ad_rights_invoices: [] }; uncertain = false; uploaded.length = removed.length = signed.length = 0; };
  const form = (name = `ad_rights_invoice_${id}`, contents = '%PDF-test', filename = 'Original Invoice.pdf') => {
    const body = new FormData();
    body.set('ad_rights_invoice_version', '1');
    body.set('ad_rights_baseline', JSON.stringify({ amounts: row.payment_ad_rights, invoices: row.payment_ad_rights_invoices }));
    body.set('ad_rights_entries', JSON.stringify([{ entry_id: id, rate: '1', months: '2' }]));
    body.append(name, new Blob([contents], { type: 'application/pdf' }), filename);
    return body;
  };
  const save = body => fetch(url, { method: 'PATCH', headers: { Cookie: cookie, Origin: base }, body });
  try {
    reset();
    assert.equal((await save(form('unexpected'))).status, 400);
    assert.equal(uploaded.length, 0);
    const duplicate = form(); duplicate.append(`ad_rights_invoice_${id}`, new Blob(['x']), 'second');
    assert.equal((await save(duplicate)).status, 400);
    assert.equal(uploaded.length, 0);
    const saved = await save(form()); assert.equal(saved.status, 200);
    const data = (await saved.json()).data;
    assert.equal(data.payment_invoice_path, 'general');
    assert.equal(data.payment_ad_rights_invoices[0].file_name, 'Original Invoice.pdf');
    assert.match(uploaded[0].path, /^creator-ad-rights-invoices\//);
    assert.equal(uploaded[0].bucket, 'creator-ad-rights-invoices');
    assert.equal(uploaded[0].options.contentType, 'application/pdf');
    const link = `${base}/api/influencers/${id}/ad-rights-invoices/${id}`;
    assert.equal((await fetch(link)).status, 401);
    access = false;
    assert.equal((await fetch(link, { headers: { Cookie: cookie } })).status, 403);
    access = true;
    assert.equal((await fetch(link, { headers: { Cookie: cookie } })).status, 200);
    assert.deepEqual(signed[0].options, {});
    assert.equal(signed[0].bucket, 'creator-ad-rights-invoices');
    reset();
    assert.equal((await save(form(undefined, '<svg onload="alert(1)"></svg>', 'unsafe.svg'))).status, 200);
    await fetch(link, { headers: { Cookie: cookie } });
    assert.equal(signed[0].options.download, 'unsafe.svg');
    assert.equal(uploaded[0].options.contentType, 'application/octet-stream');
    reset(); const stale = form();
    stale.append('invoice', new Blob(['general'], { type: 'application/pdf' }), 'general.pdf');
    row.payment_ad_rights = '9*1=9';
    assert.equal((await save(stale)).status, 409);
    assert.equal(removed.length, 2);
    assert.equal(removed[0].bucket, 'creator-ad-rights-invoices');
    assert.notEqual(removed[1].bucket, 'creator-ad-rights-invoices');
    assert.equal(uploaded[1].options.contentType, 'application/pdf');
    reset(); uncertain = true;
    assert.equal((await save(form())).status, 500);
    assert.equal(removed.length, 0);
    assert.equal(row.payment_ad_rights_invoices.length, 1);
    reset();
    assert.equal((await save(form(undefined, Buffer.alloc(20 * 1024 * 1024 + 1)))).status, 400);
    assert.equal(uploaded.length, 0);
  } finally { access = true; await new Promise(resolve => server.close(resolve)); }
});
