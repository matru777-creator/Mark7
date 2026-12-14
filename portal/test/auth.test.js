import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import * as auth from '../src/auth.js';
import { startApp, signupFields, SECRET } from './helpers.js';

describe('auth primitives', () => {
  test('bcrypt hash verifies only the right password', async () => {
    const h = await auth.hashPassword('CorrectHorse42');
    assert.match(h, /^\$2[aby]\$11\$/);
    assert.equal(await auth.verifyPassword('CorrectHorse42', h), true);
    assert.equal(await auth.verifyPassword('correcthorse42', h), false);
    assert.equal(await auth.verifyPassword('x', ''), false);
  });
  test('password and signup validation', () => {
    assert.ok(auth.passwordProblem('short1'));
    assert.ok(auth.passwordProblem('onlyletterslong'));
    assert.ok(auth.passwordProblem('a1'.repeat(40)));
    assert.equal(auth.passwordProblem('GoodPassword9'), null);
    assert.deepEqual(auth.validateSignup(signupFields()), {});
    const e = auth.validateSignup({ businessName: 'A', name: '', email: 'nope', password: 'x' });
    assert.deepEqual(Object.keys(e).sort(), ['businessName', 'email', 'name', 'password']);
    assert.equal(auth.normaliseEmail('  Priya@Example.IN '), 'priya@example.in');
  });
  test('CSRF token is bound to cookie value and secret', () => {
    const t = auth.csrfTokenFor('cookie-a', SECRET);
    assert.equal(auth.verifyCsrf('cookie-a', t, SECRET), true);
    assert.equal(auth.verifyCsrf('cookie-b', t, SECRET), false);
    assert.equal(auth.verifyCsrf('cookie-a', t, 'other-secret'.padEnd(40, 'q')), false);
    assert.equal(auth.verifyCsrf('cookie-a', undefined, SECRET), false);
    assert.equal(auth.verifyCsrf('', t, SECRET), false);
  });
  test('tokens are random and hashed', () => {
    const a = auth.randomToken(), b = auth.randomToken();
    assert.notEqual(a, b);
    assert.equal(auth.hashToken(a).length, 64);
    assert.notEqual(auth.hashToken(a), a);
  });
  test('chatwoot password meets Devise content rules', () => {
    const p = auth.chatwootPassword();
    assert.match(p, /[A-Z]/); assert.match(p, /[a-z]/); assert.match(p, /[0-9]/); assert.match(p, /[^A-Za-z0-9]/);
  });
  test('rate limiter blocks after limit and resets after window', () => {
    let t = 0;
    const rl = auth.createRateLimiter({ limit: 2, windowMs: 1000, now: () => t });
    assert.equal(rl.hit('k'), true); assert.equal(rl.hit('k'), true); assert.equal(rl.hit('k'), false);
    t = 1001; assert.equal(rl.hit('k'), true);
  });
  test('cookie serialisation sets security flags', () => {
    const c = auth.serializeCookie('__Host-m7_sid', 'abc', { maxAgeSec: 60, secure: true });
    assert.match(c, /HttpOnly/); assert.match(c, /Secure/); assert.match(c, /SameSite=Lax/); assert.match(c, /Path=\//);
    assert.deepEqual(auth.parseCookies('a=1; b=hello%20there'), { a: '1', b: 'hello there' });
  });
});

describe('auth over HTTP', () => {
  test('signup creates a business, a hashed password, a session and starts the trial', async () => {
    const app = await startApp();
    try {
      const c = app.client();
      const res = await c.submit('/signup', '/signup', signupFields());
      assert.equal(res.status, 303); assert.equal(res.location, '/dashboard');
      const user = await app.store.getUserByEmail('priya@sharmadental.in');
      assert.ok(user); assert.notEqual(user.passwordHash, 'SmileBright2026');
      const b = await app.store.getBusiness(user.businessId);
      assert.equal(b.planStatus, 'trialing');
      assert.ok(new Date(b.trialEndsAt) - Date.now() > 13.9 * 86400000);
      const dash = await c.get('/dashboard');
      assert.equal(dash.status, 200);
      assert.match(dash.text, /Sharma Dental Clinic/);
      assert.match(dash.text, /Free trial, 14 days left/);
      assert.match(dash.headers.get('content-security-policy'), /frame-ancestors 'none'/);
    } finally { await app.close(); }
  });
  test('POST without a valid CSRF token is rejected', async () => {
    const app = await startApp();
    try {
      const c = app.client();
      await c.get('/signup');
      const res = await c.post('/signup', { form: { _csrf: 'forged', ...signupFields() } });
      assert.equal(res.status, 403);
      assert.equal(await app.store.getUserByEmail('priya@sharmadental.in'), null);
      const res2 = await app.client().post('/login', { form: { email: 'a@b.in', password: 'x' } });
      assert.equal(res2.status, 403);
    } finally { await app.close(); }
  });
  test('duplicate email, wrong password, right password, logout', async () => {
    const app = await startApp();
    try {
      await app.client().submit('/signup', '/signup', signupFields());
      const dup = await app.client().submit('/signup', '/signup', signupFields({ email: 'PRIYA@sharmadental.in' }));
      assert.equal(dup.status, 422); assert.match(dup.text, /already has a Mark7 account/);
      const c = app.client();
      const bad = await c.submit('/login', '/login', { email: 'priya@sharmadental.in', password: 'WrongPassword1' });
      assert.equal(bad.status, 401);
      const unknown = await c.submit('/login', '/login', { email: 'nobody@x.in', password: 'WrongPassword1' });
      assert.equal(unknown.status, 401);
      const ok = await c.submit('/login', '/login', { email: 'Priya@SharmaDental.in', password: 'SmileBright2026' });
      assert.equal(ok.status, 303);
      assert.equal((await c.get('/dashboard')).status, 200);
      const out = await c.submit('/dashboard', '/logout', {});
      assert.equal(out.status, 303);
      const after = await c.get('/dashboard');
      assert.equal(after.status, 303); assert.equal(after.location, '/login');
    } finally { await app.close(); }
  });
  test('login is rate limited', async () => {
    const app = await startApp();
    try {
      const c = app.client();
      let last;
      for (let i = 0; i < 11; i++) last = await c.submit('/login', '/login', { email: 'x@y.in', password: 'Nope12345678' });
      assert.equal(last.status, 429);
    } finally { await app.close(); }
  });
  test('password reset: email link works once, rotates password and sessions', async () => {
    const app = await startApp();
    try {
      const owner = app.client();
      await owner.submit('/signup', '/signup', signupFields());
      const c = app.client();
      const sent = await c.submit('/forgot', '/forgot', { email: 'priya@sharmadental.in' });
      assert.equal(sent.status, 200); assert.match(sent.text, /reset link is on its way/);
      const ghost = await c.submit('/forgot', '/forgot', { email: 'ghost@nowhere.in' });
      assert.match(ghost.text, /reset link is on its way/); // no account enumeration
      assert.equal(app.mail.length, 1);
      const token = /token=([^\s]+)/.exec(app.mail[0].text)[1];
      const weak = await c.submit(`/reset?token=${token}`, '/reset', { token: decodeURIComponent(token), password: 'short' });
      assert.equal(weak.status, 422);
      const done = await c.submit(`/reset?token=${token}`, '/reset', { token: decodeURIComponent(token), password: 'NewSecret2027' });
      assert.equal(done.status, 303);
      const again = await c.submit(`/reset?token=${token}`, '/reset', { token: decodeURIComponent(token), password: 'Another2028x' });
      assert.equal(again.status, 400);
      assert.equal((await owner.get('/dashboard')).status, 303, 'old session revoked');
      const login = await app.client().submit('/login', '/login', { email: 'priya@sharmadental.in', password: 'NewSecret2027' });
      assert.equal(login.status, 303);
    } finally { await app.close(); }
  });
  test('createApp refuses a weak session secret', async () => {
    await assert.rejects(startApp({ config: { ...(await import('./helpers.js')).baseConfig(), sessionSecret: 'short' } }), /PORTAL_SESSION_SECRET/);
  });
});
