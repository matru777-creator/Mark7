import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { verifyWebhookSignature, verifyCheckoutSignature, mapSubscriptionStatus, createRazorpayClient } from '../src/razorpay.js';
import { accessState, applyWebhookEvent, ensureRazorpayPlan, subscriptionStartAt } from '../src/billing.js';
import { priceBreakdown, formatInr } from '../src/config.js';
import { createMemoryStore } from '../src/store/memory.js';
import { startApp, baseConfig, signupFields } from './helpers.js';

const WH_SECRET = 'whsec_test_mark7';
const KEY_SECRET = 'rzp_test_secret_mark7';
const sign = (secret, data) => crypto.createHmac('sha256', secret).update(data).digest('hex');
const subEvent = (event, sub) => ({ entity: 'event', event, payload: { subscription: { entity: { id: 'sub_TEST1', status: 'active', notes: {}, ...sub } } } });

describe('signature verification', () => {
  test('webhook signature: valid, tampered body, wrong secret, missing header', () => {
    const body = JSON.stringify(subEvent('subscription.activated', {}));
    const sig = sign(WH_SECRET, body);
    assert.equal(verifyWebhookSignature(body, sig, WH_SECRET), true);
    assert.equal(verifyWebhookSignature(Buffer.from(body), sig, WH_SECRET), true);
    assert.equal(verifyWebhookSignature(body.replace('activated', 'cancelled'), sig, WH_SECRET), false);
    assert.equal(verifyWebhookSignature(body, sign('other', body), WH_SECRET), false);
    assert.equal(verifyWebhookSignature(body, undefined, WH_SECRET), false);
    assert.equal(verifyWebhookSignature(body, sig, ''), false);
    assert.equal(verifyWebhookSignature(body, sig.slice(0, 10), WH_SECRET), false);
  });
  test('checkout signature = HMAC(payment_id|subscription_id, key_secret)', () => {
    const signature = sign(KEY_SECRET, 'pay_ABC|sub_XYZ');
    assert.equal(verifyCheckoutSignature({ paymentId: 'pay_ABC', subscriptionId: 'sub_XYZ', signature }, KEY_SECRET), true);
    assert.equal(verifyCheckoutSignature({ paymentId: 'pay_ABC', subscriptionId: 'sub_OTHER', signature }, KEY_SECRET), false);
    assert.equal(verifyCheckoutSignature({ paymentId: 'pay_ABC', subscriptionId: 'sub_XYZ', signature }, ''), false);
  });
});

describe('pricing and gating', () => {
  test('GST breakdown in paise', () => {
    assert.deepEqual(priceBreakdown('starter'), { basePaise: 99900, gstPaise: 17982, totalPaise: 117882 });
    assert.deepEqual(priceBreakdown('growth'), { basePaise: 249900, gstPaise: 44982, totalPaise: 294882 });
    assert.deepEqual(priceBreakdown('pro'), { basePaise: 499900, gstPaise: 89982, totalPaise: 589882 });
    assert.equal(formatInr(117882), '₹1,178.82');
    assert.equal(formatInr(249900), '₹2,499');
  });
  test('accessState: trial, expired, paid, grace, halted', () => {
    const now = new Date('2026-12-15T00:00:00Z');
    const later = new Date('2026-12-20T00:00:00Z'), earlier = new Date('2026-12-10T00:00:00Z');
    assert.equal(accessState({ planStatus: 'trialing', trialEndsAt: later }, now).kind, 'trial');
    assert.equal(accessState({ planStatus: 'trialing', trialEndsAt: later }, now).trialDaysLeft, 5);
    assert.equal(accessState({ planStatus: 'trialing', trialEndsAt: earlier }, now).full, false);
    assert.equal(accessState({ planStatus: 'active', trialEndsAt: earlier }, now).kind, 'paid');
    assert.equal(accessState({ planStatus: 'past_due', trialEndsAt: earlier }, now).full, true);
    assert.equal(accessState({ planStatus: 'halted', trialEndsAt: earlier }, now).label, 'Payment failed');
    assert.equal(accessState({ planStatus: 'created', trialEndsAt: earlier }, now).kind, 'locked');
    assert.equal(mapSubscriptionStatus('pending'), 'past_due');
    assert.equal(mapSubscriptionStatus('completed'), 'cancelled');
  });
  test('subscription starts at trial end when trial remains', () => {
    const now = new Date('2026-12-15T00:00:00Z');
    assert.equal(subscriptionStartAt({ trialEndsAt: new Date('2026-12-29T00:00:00Z') }, now), Math.floor(Date.parse('2026-12-29T00:00:00Z') / 1000));
    assert.equal(subscriptionStartAt({ trialEndsAt: new Date('2026-12-15T00:05:00Z') }, now), undefined);
  });
  test('Razorpay plan is created once, GST-inclusive, then cached', async () => {
    const store = createMemoryStore(); const calls = [];
    const rzp = { createPlan: async (p) => { calls.push(p); return { id: 'plan_G1' }; } };
    assert.equal(await ensureRazorpayPlan({ planId: 'growth', store, rzp }), 'plan_G1');
    assert.equal(await ensureRazorpayPlan({ planId: 'growth', store, rzp }), 'plan_G1');
    assert.equal(calls.length, 1); assert.equal(calls[0].amountPaise, 294882);
    assert.equal(await ensureRazorpayPlan({ planId: 'pro', store, rzp, configuredIds: { pro: 'plan_ENV' } }), 'plan_ENV');
  });
  test('Razorpay client uses basic auth and correct subscription body', async () => {
    let seen;
    const fetchImpl = async (url, init) => { seen = { url, init }; return new Response(JSON.stringify({ id: 'sub_1', status: 'created' }), { status: 200 }); };
    const c = createRazorpayClient({ keyId: 'rzp_test_k', keySecret: 's', fetchImpl });
    await c.createSubscription({ planId: 'plan_1', startAt: 123, notes: { business_id: '7' } });
    assert.equal(seen.url, 'https://api.razorpay.com/v1/subscriptions');
    assert.equal(seen.init.headers.Authorization, 'Basic ' + Buffer.from('rzp_test_k:s').toString('base64'));
    assert.deepEqual(JSON.parse(seen.init.body), { plan_id: 'plan_1', total_count: 120, quantity: 1, customer_notify: 1, start_at: 123, notes: { business_id: '7' } });
  });
  test('applyWebhookEvent maps status and finds business by notes', async () => {
    const store = createMemoryStore();
    const { business } = await store.createBusinessWithOwner({ businessName: 'B', name: 'N', email: 'n@b.in', passwordHash: 'x', trialEndsAt: new Date() });
    const r = await applyWebhookEvent({ payload: subEvent('subscription.activated', { notes: { business_id: String(business.id), mark7_plan: 'pro' }, current_end: 1767225600 }), store });
    assert.match(r, /trialing -> active/);
    const b = await store.getBusiness(business.id);
    assert.equal(b.plan, 'pro'); assert.equal(b.rzpSubscriptionId, 'sub_TEST1'); assert.equal(+b.currentPeriodEnd, 1767225600000);
    assert.equal(await applyWebhookEvent({ payload: { event: 'payment.captured' }, store }), 'ignored');
  });
});

describe('billing over HTTP', () => {
  const rzConfig = () => baseConfig({ razorpay: { keyId: 'rzp_test_key', keySecret: KEY_SECRET, webhookSecret: WH_SECRET, planIds: {} } });

  test('billing page shows "not configured" and GST pricing when keys are absent', async () => {
    const app = await startApp();
    try {
      const c = app.client();
      await c.submit('/signup', '/signup', signupFields());
      const page = await c.get('/billing');
      assert.equal(page.status, 200);
      assert.match(page.text, /Billing is not configured/);
      assert.match(page.text, /₹999/); assert.match(page.text, /₹1,178\.82/); assert.match(page.text, /₹2,499/); assert.match(page.text, /₹4,999/);
      assert.doesNotMatch(page.text, /checkout\.razorpay\.com/);
      const co = await c.post('/billing/checkout', { json: { plan: 'starter' }, headers: { 'x-csrf-token': c.csrfFrom(page.text) } });
      assert.equal(co.status, 503);
      const wh = await c.post('/webhooks/razorpay', { raw: '{}', headers: { 'content-type': 'application/json' } });
      assert.equal(wh.status, 503);
    } finally { await app.close(); }
  });

  test('checkout -> verify -> webhook lifecycle with signature checks and idempotency', async () => {
    const rzpCalls = [];
    const rzp = {
      configured: true,
      createPlan: async (p) => { rzpCalls.push(['plan', p]); return { id: 'plan_S' }; },
      createSubscription: async (s) => { rzpCalls.push(['sub', s]); return { id: 'sub_TEST1', status: 'created' }; },
      fetchSubscription: async () => ({ id: 'sub_TEST1', status: 'authenticated', notes: { mark7_plan: 'starter' } }),
      cancelSubscription: async () => ({}),
    };
    const app = await startApp({ config: rzConfig(), rzp });
    try {
      const c = app.client();
      await c.submit('/signup', '/signup', signupFields());
      const page = await c.get('/billing');
      assert.match(page.text, /checkout\.razorpay\.com/);
      assert.match(page.headers.get('content-security-policy'), /razorpay\.com/);
      const csrf = c.csrfFrom(page.text);
      const noCsrf = await c.post('/billing/checkout', { json: { plan: 'starter' } });
      assert.equal(noCsrf.status, 403);
      const co = await c.post('/billing/checkout', { json: { plan: 'starter' }, headers: { 'x-csrf-token': csrf } });
      assert.equal(co.status, 200); assert.equal(JSON.parse(co.text).subscriptionId, 'sub_TEST1');
      const subReq = rzpCalls.find((x) => x[0] === 'sub')[1];
      assert.ok(subReq.startAt > Date.now() / 1000 + 13 * 86400, 'first charge deferred to trial end');
      assert.equal(subReq.notes.mark7_plan, 'starter');

      const forged = await c.post('/billing/verify', { json: { razorpay_payment_id: 'pay_1', razorpay_subscription_id: 'sub_TEST1', razorpay_signature: 'bad' }, headers: { 'x-csrf-token': csrf } });
      assert.equal(forged.status, 400);
      const good = await c.post('/billing/verify', { json: { razorpay_payment_id: 'pay_1', razorpay_subscription_id: 'sub_TEST1', razorpay_signature: sign(KEY_SECRET, 'pay_1|sub_TEST1'), plan: 'starter' }, headers: { 'x-csrf-token': csrf } });
      assert.equal(good.status, 200);
      const user = await app.store.getUserByEmail('priya@sharmadental.in');
      let b = await app.store.getBusiness(user.businessId);
      assert.equal(b.planStatus, 'authenticated'); assert.equal(b.plan, 'starter');

      const body = JSON.stringify(subEvent('subscription.halted', { status: 'halted' }));
      const bad = await app.client().post('/webhooks/razorpay', { raw: body, headers: { 'content-type': 'application/json', 'x-razorpay-signature': sign('wrong', body) } });
      assert.equal(bad.status, 400);
      assert.equal((await app.store.getBusiness(b.id)).planStatus, 'authenticated');

      const hdr = { 'content-type': 'application/json', 'x-razorpay-signature': sign(WH_SECRET, body), 'x-razorpay-event-id': 'evt_1' };
      const ok = await app.client().post('/webhooks/razorpay', { raw: body, headers: hdr });
      assert.equal(ok.status, 200);
      b = await app.store.getBusiness(b.id);
      assert.equal(b.planStatus, 'halted');
      // replay of the same event id is ignored
      await app.store.updateBusiness(b.id, { planStatus: 'active' });
      const replay = await app.client().post('/webhooks/razorpay', { raw: body, headers: hdr });
      assert.equal(JSON.parse(replay.text).duplicate, true);
      assert.equal((await app.store.getBusiness(b.id)).planStatus, 'active');
    } finally { await app.close(); }
  });

  test('expired trial locks the Inbox button and shows plan picker', async () => {
    const app = await startApp({ now: () => new Date(Date.now() + 15 * 86400000) });
    try {
      const c = app.client();
      await c.submit('/signup', '/signup', signupFields());
      const user = await app.store.getUserByEmail('priya@sharmadental.in');
      await app.store.updateBusiness(user.businessId, { trialEndsAt: new Date(Date.now() - 1000) });
      const dash = await c.get('/dashboard');
      assert.match(dash.text, /Trial ended/);
      assert.match(dash.text, /Your trial has ended/);
      const go = await c.post('/go/inbox', { form: { _csrf: c.csrfFrom(dash.text) } });
      assert.equal(go.location, '/billing');
    } finally { await app.close(); }
  });
});
