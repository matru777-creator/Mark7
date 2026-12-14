import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { createChatwootClient } from '../src/chatwoot.js';
import { startApp, signupFields } from './helpers.js';

/** Mock fetch that answers like Chatwoot's Platform API and records every call. */
function mockChatwoot({ failUserWith, failLogin } = {}) {
  const calls = [];
  const fetchImpl = async (url, init) => {
    const u = new URL(url); const body = init.body ? JSON.parse(init.body) : null;
    calls.push({ method: init.method, path: u.pathname, body, headers: init.headers });
    const reply = (status, obj) => new Response(JSON.stringify(obj), { status, headers: { 'content-type': 'application/json' } });
    if (init.headers.api_access_token !== 'pf_token') return reply(401, { error: 'Invalid access_token' });
    if (init.method === 'POST' && u.pathname === '/platform/api/v1/accounts') return reply(200, { id: 41, name: body.name });
    if (init.method === 'POST' && u.pathname === '/platform/api/v1/users') return failUserWith ? reply(failUserWith, { error: 'Non permissible resource' }) : reply(200, { id: 77, email: body.email });
    if (init.method === 'POST' && u.pathname === '/platform/api/v1/accounts/41/account_users') return reply(200, { account_id: 41, user_id: body.user_id, role: body.role });
    if (init.method === 'PATCH' && u.pathname === '/platform/api/v1/accounts/41') return reply(200, { id: 41, status: body.status });
    if (init.method === 'GET' && u.pathname === '/platform/api/v1/users/77/login') return failLogin ? reply(500, { error: 'boom' }) : reply(200, { url: 'https://inbox.test.in/app/login?email=priya%40sharmadental.in&sso_auth_token=abc' });
    return reply(404, { error: 'not found' });
  };
  return { calls, fetchImpl };
}

describe('Chatwoot Platform API client', () => {
  test('provisionBusiness: account -> user -> administrator membership, with token header', async () => {
    const m = mockChatwoot();
    const cw = createChatwootClient({ baseUrl: 'http://inbox:3000/', token: 'pf_token', fetchImpl: m.fetchImpl });
    const r = await cw.provisionBusiness({ businessName: 'Sharma Dental', ownerName: 'Priya', ownerEmail: 'priya@sharmadental.in' });
    assert.deepEqual(r, { accountId: 41, userId: 77 });
    assert.deepEqual(m.calls.map((c) => `${c.method} ${c.path}`), [
      'POST /platform/api/v1/accounts', 'POST /platform/api/v1/users', 'POST /platform/api/v1/accounts/41/account_users']);
    assert.equal(m.calls[0].body.name, 'Sharma Dental');
    assert.equal(m.calls[1].body.email, 'priya@sharmadental.in');
    assert.match(m.calls[1].body.password, /[A-Z]/);
    assert.deepEqual(m.calls[2].body, { user_id: 77, role: 'administrator' });
    assert.ok(m.calls.every((c) => c.headers.api_access_token === 'pf_token'));
  });
  test('retry reuses stored ids (no duplicate account)', async () => {
    const m = mockChatwoot();
    const cw = createChatwootClient({ baseUrl: 'http://inbox:3000', token: 'pf_token', fetchImpl: m.fetchImpl });
    await cw.provisionBusiness({ businessName: 'X', ownerName: 'Y', ownerEmail: 'y@x.in', existing: { accountId: 41 } });
    assert.deepEqual(m.calls.map((c) => c.path), ['/platform/api/v1/users', '/platform/api/v1/accounts/41/account_users']);
  });
  test('existing foreign user maps to a clear 409 and keeps partial ids', async () => {
    const m = mockChatwoot({ failUserWith: 401 });
    const cw = createChatwootClient({ baseUrl: 'http://inbox:3000', token: 'pf_token', fetchImpl: m.fetchImpl });
    await assert.rejects(cw.provisionBusiness({ businessName: 'X', ownerName: 'Y', ownerEmail: 'y@x.in' }), (e) => {
      assert.equal(e.status, 409); assert.match(e.message, /already has a Mark7 Inbox login/); assert.deepEqual(e.partial, { accountId: 41, userId: undefined });
      return true;
    });
  });
  test('ssoLink, setAccountStatus, bad token, not configured', async () => {
    const m = mockChatwoot();
    const cw = createChatwootClient({ baseUrl: 'http://inbox:3000', token: 'pf_token', fetchImpl: m.fetchImpl });
    assert.match(await cw.ssoLink(77), /sso_auth_token=abc/);
    assert.equal((await cw.setAccountStatus(41, 'suspended')).status, 'suspended');
    const bad = createChatwootClient({ baseUrl: 'http://inbox:3000', token: 'wrong', fetchImpl: m.fetchImpl });
    await assert.rejects(bad.createAccount('x'), (e) => e.status === 401 && /Invalid access_token/.test(e.message));
    const none = createChatwootClient({ baseUrl: 'http://inbox:3000', token: '', fetchImpl: m.fetchImpl });
    assert.equal(none.configured, false);
    await assert.rejects(none.createAccount('x'), /not configured/);
  });
});

describe('provisioning over HTTP', () => {
  test('signup provisions the inbox and Open Inbox redirects to the SSO link', async () => {
    const m = mockChatwoot();
    const chatwoot = createChatwootClient({ baseUrl: 'http://inbox:3000', token: 'pf_token', fetchImpl: m.fetchImpl });
    const app = await startApp({ chatwoot });
    try {
      const c = app.client();
      await c.submit('/signup', '/signup', signupFields());
      const user = await app.store.getUserByEmail('priya@sharmadental.in');
      const b = await app.store.getBusiness(user.businessId);
      assert.equal(b.inboxStatus, 'ready'); assert.equal(b.inboxAccountId, 41); assert.equal(b.inboxUserId, 77);
      const dash = await c.get('/dashboard');
      assert.match(dash.text, /Open Inbox/);
      const go = await c.post('/go/inbox', { form: { _csrf: c.csrfFrom(dash.text) } });
      assert.equal(go.status, 303);
      assert.equal(go.location, 'https://inbox.test.in/app/login?email=priya%40sharmadental.in&sso_auth_token=abc');
    } finally { await app.close(); }
  });
  test('SSO failure falls back to the Inbox login page; provisioning failure offers retry', async () => {
    const m = mockChatwoot({ failLogin: true });
    const app = await startApp({ chatwoot: createChatwootClient({ baseUrl: 'http://inbox:3000', token: 'pf_token', fetchImpl: m.fetchImpl }) });
    try {
      const c = app.client();
      await c.submit('/signup', '/signup', signupFields());
      const dash = await c.get('/dashboard');
      const go = await c.post('/go/inbox', { form: { _csrf: c.csrfFrom(dash.text) } });
      assert.equal(go.location, 'https://inbox.test.in/app/login');
    } finally { await app.close(); }

    const down = { configured: true, provisionBusiness: async () => { const e = new Error('ECONNREFUSED'); e.partial = { accountId: 41 }; throw e; } };
    const app2 = await startApp({ chatwoot: down });
    try {
      const c = app2.client();
      await c.submit('/signup', '/signup', signupFields());
      const user = await app2.store.getUserByEmail('priya@sharmadental.in');
      const b = await app2.store.getBusiness(user.businessId);
      assert.equal(b.inboxStatus, 'error'); assert.equal(b.inboxAccountId, 41);
      assert.match((await c.get('/dashboard')).text, /Try setup again/);
    } finally { await app2.close(); }
  });
  test('Flows access request records it and emails the admin once', async () => {
    const app = await startApp();
    try {
      const c = app.client();
      await c.submit('/signup', '/signup', signupFields());
      await c.submit('/dashboard', '/flows/request', {});
      await c.submit('/dashboard', '/flows/request', {});
      const toAdmin = app.mail.filter((x) => x.to === 'admin@test.in');
      assert.equal(toAdmin.length, 1); assert.match(toAdmin[0].text, /priya@sharmadental\.in/);
      assert.match((await c.get('/dashboard')).text, /Access requested/);
    } finally { await app.close(); }
  });
});
