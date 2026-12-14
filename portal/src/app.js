// Mark7 Portal HTTP app: zero-framework router on node:http. createApp() is dependency-injected for tests.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import * as auth from './auth.js';
import * as views from './views.js';
import { PLANS, TRIAL_DAYS, billingConfigured } from './config.js';
import { accessState, ensureRazorpayPlan, subscriptionStartAt, applyWebhookEvent } from './billing.js';
import { verifyCheckoutSignature, verifyWebhookSignature, mapSubscriptionStatus } from './razorpay.js';

const PUBLIC_DIR = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'public');
const STATIC = { '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.svg': 'image/svg+xml' };
const MAX_BODY = 64 * 1024;

class HttpError extends Error { constructor(status, message) { super(message); this.status = status; } }

function readBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = []; let size = 0;
    req.on('data', (c) => { size += c.length; if (size > MAX_BODY) { reject(new HttpError(413, 'Request too large')); req.destroy(); } else chunks.push(c); });
    req.on('end', () => resolve(Buffer.concat(chunks)));
    req.on('error', reject);
  });
}
function parseBody(req, raw) {
  const type = String(req.headers['content-type'] || '');
  if (type.includes('application/json')) { try { return JSON.parse(raw.toString('utf8') || '{}'); } catch { throw new HttpError(400, 'Invalid JSON'); } }
  return Object.fromEntries(new URLSearchParams(raw.toString('utf8')));
}

export function createApp({ config, store, chatwoot, rzp, mailer, log = console, now = () => new Date() }) {
  if (!config.sessionSecret || config.sessionSecret.length < 32) throw new Error('PORTAL_SESSION_SECRET must be set (at least 32 characters).');
  const secure = config.secureCookies;
  const SID = secure ? '__Host-m7_sid' : 'm7_sid';
  const CSRF = secure ? '__Host-m7_csrf' : 'm7_csrf';
  const loginLimiter = auth.createRateLimiter({ limit: 10, windowMs: 15 * 60000 });
  const forgotLimiter = auth.createRateLimiter({ limit: 5, windowMs: 15 * 60000 });
  const signupLimiter = auth.createRateLimiter({ limit: 10, windowMs: 60 * 60000 });
  const billingReady = billingConfigured(config);
  const urls = { inbox: config.inboxPublicUrl, flows: config.flowsPublicUrl };

  // ---------- helpers ----------
  const clientIp = (req) => String(req.headers['x-forwarded-for'] || '').split(',')[0].trim() || req.socket.remoteAddress || '?';
  function send(res, status, body, headers = {}) {
    res.writeHead(status, { 'Content-Type': 'text/html; charset=utf-8', ...headers });
    res.end(body);
  }
  const json = (res, status, obj) => send(res, status, JSON.stringify(obj), { 'Content-Type': 'application/json' });
  const addCookie = (res, c) => { const prev = res.getHeader('Set-Cookie') || []; res.setHeader('Set-Cookie', [...[].concat(prev), c]); };
  const redirect = (res, location, cookies = []) => { cookies.forEach((c) => addCookie(res, c)); res.writeHead(303, { Location: location }); res.end(); };

  function securityHeaders(res, { billing = false } = {}) {
    const rz = billing ? ' https://*.razorpay.com' : '';
    res.setHeader('Content-Security-Policy', [
      "default-src 'self'", `script-src 'self'${rz}`, "style-src 'self' https://fonts.googleapis.com", 'font-src https://fonts.gstatic.com',
      "img-src 'self' data: https:", `connect-src 'self'${rz}`, `frame-src${billing ? rz : " 'none'"}`, "base-uri 'none'", "form-action 'self' " + urls.inbox, "frame-ancestors 'none'",
    ].join('; '));
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'same-origin');
    res.setHeader('X-Frame-Options', 'DENY');
    res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
    if (secure) res.setHeader('Strict-Transport-Security', 'max-age=31536000');
  }

  // Flash messages ride in a short-lived cookie.
  const setFlash = (res, kind, text) => addCookie(res, auth.serializeCookie('m7_flash', JSON.stringify({ kind, text }), { maxAgeSec: 60, secure }));
  function takeFlash(req, res) {
    const v = req.cookies.m7_flash; if (!v) return null;
    addCookie(res, auth.serializeCookie('m7_flash', '', { maxAgeSec: 0, secure }));
    try { const f = JSON.parse(v); return typeof f?.text === 'string' ? { kind: String(f.kind), text: f.text.slice(0, 300) } : null; } catch { return null; }
  }

  function csrfFor(req, res) {
    let c = req.cookies[CSRF];
    if (!c || c.length < 20) { c = auth.randomToken(24); req.cookies[CSRF] = c; addCookie(res, auth.serializeCookie(CSRF, c, { maxAgeSec: 30 * 86400, secure })); }
    return auth.csrfTokenFor(c, config.sessionSecret);
  }
  function requireCsrf(req, body) {
    const submitted = body?._csrf || req.headers['x-csrf-token'];
    if (!auth.verifyCsrf(req.cookies[CSRF], submitted, config.sessionSecret)) throw new HttpError(403, 'Your session expired. Go back, refresh the page and try again.');
  }

  async function startSession(res, userId) {
    const token = auth.randomToken(32);
    await store.createSession({ tokenHash: auth.hashToken(token), userId, expiresAt: new Date(now().getTime() + auth.SESSION_TTL_MS) });
    addCookie(res, auth.serializeCookie(SID, token, { maxAgeSec: auth.SESSION_TTL_MS / 1000, secure }));
    // rotate the CSRF secret on privilege change
    const c = auth.randomToken(24);
    addCookie(res, auth.serializeCookie(CSRF, c, { maxAgeSec: 30 * 86400, secure }));
    return c;
  }
  async function currentUser(req) {
    const token = req.cookies[SID]; if (!token) return null;
    const s = await store.getSession(auth.hashToken(token)); if (!s) return null;
    const user = await store.getUserById(s.userId); if (!user) return null;
    const business = await store.getBusiness(user.businessId);
    return business ? { user, business } : null;
  }
  async function requireUser(req) {
    const ctx = await currentUser(req);
    if (!ctx) throw Object.assign(new HttpError(401, 'Please sign in'), { redirect: '/login' });
    return ctx;
  }

  async function provisionInbox(business, user) {
    if (!chatwoot.configured) return store.updateBusiness(business.id, { inboxStatus: 'pending', inboxError: null });
    try {
      const { accountId, userId } = await chatwoot.provisionBusiness({
        businessName: business.name, ownerName: user.name, ownerEmail: user.email,
        existing: { accountId: business.inboxAccountId, userId: business.inboxUserId },
      });
      return store.updateBusiness(business.id, { inboxAccountId: accountId, inboxUserId: userId, inboxStatus: 'ready', inboxError: null });
    } catch (e) {
      log.error(`[portal] inbox provisioning failed for business ${business.id}: ${e.message}`);
      return store.updateBusiness(business.id, {
        inboxAccountId: e.partial?.accountId ?? business.inboxAccountId, inboxUserId: e.partial?.userId ?? business.inboxUserId,
        inboxStatus: 'error', inboxError: e.status === 409 ? e.message : 'Mark7 Inbox did not respond. Try again in a minute.',
      });
    }
  }

  async function onPlanStatusChange(business) {
    if (!config.enforceInboxBilling || !chatwoot.configured || !business.inboxAccountId) return;
    const status = accessState(business, now()).full ? 'active' : 'suspended';
    try { await chatwoot.setAccountStatus(business.inboxAccountId, status); } catch (e) { log.error(`[portal] could not set inbox account ${business.inboxAccountId} ${status}: ${e.message}`); }
  }

  // ---------- routes ----------
  const routes = {
    'GET /healthz': async (req, res) => json(res, 200, { ok: true }),
    'GET /': async (req, res) => redirect(res, (await currentUser(req)) ? '/dashboard' : '/signup'),

    'GET /signup': async (req, res) => {
      if (await currentUser(req)) return redirect(res, '/dashboard');
      send(res, 200, views.signupPage({ csrf: csrfFor(req, res), flash: takeFlash(req, res) }));
    },
    'POST /signup': async (req, res, body) => {
      requireCsrf(req, body);
      const values = { businessName: String(body.businessName || '').trim(), name: String(body.name || '').trim(), email: auth.normaliseEmail(body.email) };
      const errors = auth.validateSignup({ ...values, password: body.password });
      if (!signupLimiter.hit(clientIp(req))) errors._ = 'Too many sign-ups from this network. Try again in an hour.';
      if (Object.keys(errors).length) return send(res, 422, views.signupPage({ csrf: csrfFor(req, res), values, errors }));
      let created;
      try {
        created = await store.createBusinessWithOwner({
          businessName: values.businessName, name: values.name, email: values.email,
          passwordHash: await auth.hashPassword(body.password), trialEndsAt: new Date(now().getTime() + TRIAL_DAYS * 86400000),
        });
      } catch (e) {
        if (e.code !== 'EMAIL_TAKEN') throw e;
        return send(res, 422, views.signupPage({ csrf: csrfFor(req, res), values, errors: { email: 'That email already has a Mark7 account. Sign in instead.' } }));
      }
      await startSession(res, created.user.id);
      const b = await provisionInbox(created.business, created.user);
      setFlash(res, b.inboxStatus === 'error' ? 'error' : 'success',
        b.inboxStatus === 'ready' ? `Welcome to Mark7. Your ${TRIAL_DAYS}-day trial has started and your inbox is ready.` : `Welcome to Mark7. Your ${TRIAL_DAYS}-day trial has started.`);
      redirect(res, '/dashboard');
    },

    'GET /login': async (req, res) => {
      if (await currentUser(req)) return redirect(res, '/dashboard');
      send(res, 200, views.loginPage({ csrf: csrfFor(req, res), flash: takeFlash(req, res) }));
    },
    'POST /login': async (req, res, body) => {
      requireCsrf(req, body);
      const email = auth.normaliseEmail(body.email);
      const key = `${clientIp(req)}|${email}`;
      if (!loginLimiter.hit(key)) return send(res, 429, views.loginPage({ csrf: csrfFor(req, res), email, error: 'Too many attempts. Wait 15 minutes, or reset your password.' }));
      const user = email ? await store.getUserByEmail(email) : null;
      const ok = user ? await auth.verifyPassword(String(body.password || ''), user.passwordHash) : (await auth.burnTime(body.password), false);
      if (!ok) return send(res, 401, views.loginPage({ csrf: csrfFor(req, res), email, error: 'That email and password do not match.' }));
      loginLimiter.reset(key);
      await startSession(res, user.id);
      redirect(res, '/dashboard');
    },
    'POST /logout': async (req, res, body) => {
      requireCsrf(req, body);
      if (req.cookies[SID]) await store.deleteSession(auth.hashToken(req.cookies[SID]));
      redirect(res, '/login', [auth.serializeCookie(SID, '', { maxAgeSec: 0, secure })]);
    },

    'GET /forgot': async (req, res) => send(res, 200, views.forgotPage({ csrf: csrfFor(req, res) })),
    'POST /forgot': async (req, res, body) => {
      requireCsrf(req, body);
      const email = auth.normaliseEmail(body.email);
      if (forgotLimiter.hit(clientIp(req)) && auth.validateEmail(email)) {
        const user = await store.getUserByEmail(email);
        if (user) {
          const token = auth.randomToken(32);
          await store.createReset({ tokenHash: auth.hashToken(token), userId: user.id, expiresAt: new Date(now().getTime() + auth.RESET_TTL_MS) });
          const link = `${config.baseUrl}/reset?token=${encodeURIComponent(token)}`;
          mailer.send({
            to: user.email, subject: 'Reset your Mark7 password',
            text: `Hi ${user.name},\n\nUse this link to choose a new Mark7 password. It works once, for one hour:\n${link}\n\nIf you did not ask for this, ignore this email.\n\nMark7`,
          }).catch((e) => log.error(`[portal] reset email failed: ${e.message}`));
        }
      }
      send(res, 200, views.forgotPage({ csrf: csrfFor(req, res), sent: true }));
    },
    'GET /reset': async (req, res, _b, url) => send(res, 200, views.resetPage({ csrf: csrfFor(req, res), token: url.searchParams.get('token') || '' })),
    'POST /reset': async (req, res, body) => {
      requireCsrf(req, body);
      const problem = auth.passwordProblem(body.password);
      if (problem) return send(res, 422, views.resetPage({ csrf: csrfFor(req, res), token: body.token, error: problem }));
      const userId = await store.consumeReset(auth.hashToken(body.token || ''));
      if (!userId) return send(res, 400, views.resetPage({ csrf: csrfFor(req, res), token: '', error: 'This reset link has expired or was already used. Ask for a new one.' }));
      await store.updatePassword(userId, await auth.hashPassword(body.password));
      await store.deleteUserSessions(userId);
      await startSession(res, userId);
      setFlash(res, 'success', 'Password updated.');
      redirect(res, '/dashboard');
    },

    'GET /dashboard': async (req, res) => {
      const { user, business } = await requireUser(req);
      send(res, 200, views.dashboardPage({ user, business, access: accessState(business, now()), csrf: csrfFor(req, res), flash: takeFlash(req, res),
        inboxConfigured: chatwoot.configured, billingReady, urls }));
    },
    'POST /inbox/retry': async (req, res, body) => {
      requireCsrf(req, body);
      const { user, business } = await requireUser(req);
      const b = await provisionInbox(business, user);
      setFlash(res, b.inboxStatus === 'ready' ? 'success' : 'error', b.inboxStatus === 'ready' ? 'Your inbox is ready.' : (b.inboxError || 'Inbox provisioning is not configured yet.'));
      redirect(res, '/dashboard');
    },
    'POST /go/inbox': async (req, res, body) => {
      requireCsrf(req, body);
      const { business } = await requireUser(req);
      if (!accessState(business, now()).full) { setFlash(res, 'error', 'Choose a plan to open Mark7 Inbox.'); return redirect(res, '/billing'); }
      const fallback = `${urls.inbox}/app/login`;
      if (business.inboxStatus !== 'ready' || !business.inboxUserId) return redirect(res, fallback);
      try { return redirect(res, await chatwoot.ssoLink(business.inboxUserId)); } catch (e) {
        log.error(`[portal] SSO link failed for business ${business.id}: ${e.message}`);
        return redirect(res, fallback);
      }
    },
    'POST /flows/request': async (req, res, body) => {
      requireCsrf(req, body);
      const { user, business } = await requireUser(req);
      if (!business.flowsRequestedAt) {
        await store.updateBusiness(business.id, { flowsRequestedAt: now() });
        if (config.adminEmail) {
          mailer.send({
            to: config.adminEmail, subject: `Mark7 Flows access: ${business.name}`,
            text: `${user.name} <${user.email}> (${business.name}, portal business #${business.id}) asked for Mark7 Flows access.\n\nInvite them: ${urls.flows} → Platform Admin → Users → Invite user, email ${user.email}.`,
          }).catch((e) => log.error(`[portal] flows request email failed: ${e.message}`));
        }
      }
      setFlash(res, 'success', 'Request sent. You will get an email invitation to Mark7 Flows.');
      redirect(res, '/dashboard');
    },

    'GET /billing': async (req, res) => {
      const { user, business } = await requireUser(req);
      securityHeaders(res, { billing: billingReady });
      send(res, 200, views.billingPage({ user, business, access: accessState(business, now()), csrf: csrfFor(req, res), flash: takeFlash(req, res), billingReady, keyId: config.razorpay.keyId }));
    },
    'POST /billing/checkout': async (req, res, body) => {
      requireCsrf(req, body);
      const { business } = await requireUser(req);
      if (!billingReady) return json(res, 503, { error: 'Billing is not configured.' });
      const planId = String(body.plan || '');
      if (!PLANS[planId]) return json(res, 400, { error: 'Unknown plan.' });
      if (['active', 'authenticated', 'past_due'].includes(business.planStatus)) return json(res, 409, { error: 'You already have a subscription. Cancel it before switching plans (plan switching is coming soon).' });
      const rzpPlanId = await ensureRazorpayPlan({ planId, store, rzp, configuredIds: config.razorpay.planIds });
      const sub = await rzp.createSubscription({ planId: rzpPlanId, startAt: subscriptionStartAt(business, now()), notes: { business_id: String(business.id), mark7_plan: planId } });
      await store.updateBusiness(business.id, { rzpSubscriptionId: sub.id });
      json(res, 200, { subscriptionId: sub.id, plan: planId, description: `Mark7 ${PLANS[planId].name} (monthly, incl. GST)` });
    },
    'POST /billing/verify': async (req, res, body) => {
      requireCsrf(req, body);
      const { business } = await requireUser(req);
      const ok = verifyCheckoutSignature({ paymentId: body.razorpay_payment_id, subscriptionId: body.razorpay_subscription_id, signature: body.razorpay_signature }, config.razorpay.keySecret);
      if (!ok || body.razorpay_subscription_id !== business.rzpSubscriptionId) return json(res, 400, { error: 'Payment could not be verified.' });
      let patch = { planStatus: 'authenticated', plan: PLANS[body.plan] ? body.plan : business.plan };
      try {
        const sub = await rzp.fetchSubscription(business.rzpSubscriptionId);
        patch = { planStatus: mapSubscriptionStatus(sub.status) === 'created' ? 'authenticated' : mapSubscriptionStatus(sub.status), plan: sub.notes?.mark7_plan || patch.plan,
          ...(sub.current_end ? { currentPeriodEnd: new Date(sub.current_end * 1000) } : {}) };
      } catch (e) { log.warn(`[portal] could not fetch subscription after checkout: ${e.message}`); }
      const updated = await store.updateBusiness(business.id, patch);
      await onPlanStatusChange(updated);
      setFlash(res, 'success', `You are on Mark7 ${PLANS[updated.plan]?.name || ''}. Thank you!`);
      json(res, 200, { ok: true });
    },
    'POST /billing/cancel': async (req, res, body) => {
      requireCsrf(req, body);
      const { business } = await requireUser(req);
      if (!billingReady || !business.rzpSubscriptionId) { setFlash(res, 'error', 'No subscription to cancel.'); return redirect(res, '/billing'); }
      try {
        await rzp.cancelSubscription(business.rzpSubscriptionId);
        setFlash(res, 'success', 'Cancelled. Your plan stays active until the end of this billing cycle.');
      } catch (e) { log.error(`[portal] cancel failed: ${e.message}`); setFlash(res, 'error', 'Could not cancel right now. Try again or contact support.'); }
      redirect(res, '/billing');
    },

    'POST /webhooks/razorpay': async (req, res, _body, _url, raw) => {
      if (!config.razorpay.webhookSecret) return json(res, 503, { error: 'webhook not configured' });
      if (!verifyWebhookSignature(raw, req.headers['x-razorpay-signature'], config.razorpay.webhookSecret)) return json(res, 400, { error: 'bad signature' });
      const eventId = String(req.headers['x-razorpay-event-id'] || crypto.createHash('sha256').update(raw).digest('hex'));
      if (!(await store.markWebhookEvent(eventId))) return json(res, 200, { ok: true, duplicate: true });
      let payload; try { payload = JSON.parse(raw.toString('utf8')); } catch { return json(res, 400, { error: 'bad json' }); }
      const result = await applyWebhookEvent({ payload, store, onStatusChange: onPlanStatusChange });
      log.info(`[portal] razorpay ${payload.event}: ${result}`);
      json(res, 200, { ok: true });
    },
  };

  async function serveStatic(res, pathname) {
    const name = path.basename(pathname);
    const type = STATIC[path.extname(name)];
    const file = path.join(PUBLIC_DIR, name);
    if (!type || !fs.existsSync(file)) throw new HttpError(404, 'Not found');
    res.writeHead(200, { 'Content-Type': type, 'Cache-Control': 'public, max-age=3600', 'X-Content-Type-Options': 'nosniff' });
    fs.createReadStream(file).pipe(res);
  }

  return async function handler(req, res) {
    const url = new URL(req.url, 'http://portal.local');
    req.cookies = auth.parseCookies(req.headers.cookie);
    try {
      if (req.method === 'GET' && url.pathname.startsWith('/static/')) return await serveStatic(res, url.pathname);
      const route = routes[`${req.method} ${url.pathname}`];
      if (!route) throw new HttpError(404, 'We could not find that page.');
      if (!res.hasHeader('Content-Security-Policy')) securityHeaders(res);
      let raw = Buffer.alloc(0), body = {};
      if (req.method === 'POST') { raw = await readBody(req); body = url.pathname.startsWith('/webhooks/') ? {} : parseBody(req, raw); }
      await route(req, res, body, url, raw);
    } catch (e) {
      if (res.headersSent) { res.end(); return; }
      if (e.redirect) return redirect(res, e.redirect);
      const status = e.status || 500;
      if (status >= 500) log.error('[portal]', e);
      const message = status >= 500 ? 'Something went wrong on our side. Please try again.' : e.message;
      if (String(req.headers.accept || '').includes('application/json') || String(req.headers['content-type'] || '').includes('json')) return json(res, status, { error: message });
      send(res, status, views.errorPage({ status, message }));
    }
  };
}
