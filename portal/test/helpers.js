// Test harness: real HTTP server on an ephemeral port, memory store, mocked Chatwoot/Razorpay/mail.
import http from 'node:http';
import { createApp } from '../src/app.js';
import { createMemoryStore } from '../src/store/memory.js';

export const SECRET = 'test-session-secret-'.padEnd(48, 'z');

export function baseConfig(overrides = {}) {
  return {
    port: 0, domain: 'test.in', baseUrl: 'http://portal.test', inboxPublicUrl: 'https://inbox.test.in', flowsPublicUrl: 'https://flows.test.in',
    secureCookies: false, sessionSecret: SECRET, adminEmail: 'admin@test.in', enforceInboxBilling: false,
    razorpay: { keyId: '', keySecret: '', webhookSecret: '', planIds: {} }, ...overrides,
  };
}
export const silentLog = { info() {}, warn() {}, error() {} };

export async function startApp({ config = baseConfig(), chatwoot, rzp, now } = {}) {
  const store = createMemoryStore();
  const mail = [];
  const mailer = { configured: true, send: async (m) => { mail.push(m); } };
  chatwoot ||= { configured: false };
  rzp ||= { configured: false };
  const server = http.createServer(createApp({ config, store, chatwoot, rzp, mailer, log: silentLog, ...(now ? { now } : {}) }));
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${server.address().port}`;
  return { store, mail, base, close: () => new Promise((r) => server.close(r)), client: () => createClient(base) };
}

/** Minimal cookie-jar client. */
export function createClient(base) {
  const jar = new Map();
  async function request(method, path, { form, json, headers = {}, raw } = {}) {
    const h = { ...headers };
    if (jar.size) h.cookie = [...jar].map(([k, v]) => `${k}=${encodeURIComponent(v)}`).join('; ');
    let body;
    if (form) { h['content-type'] = 'application/x-www-form-urlencoded'; body = new URLSearchParams(form).toString(); }
    if (json) { h['content-type'] = 'application/json'; body = JSON.stringify(json); }
    if (raw !== undefined) body = raw;
    const res = await fetch(base + path, { method, headers: h, body, redirect: 'manual' });
    for (const c of res.headers.getSetCookie()) {
      const [pair, ...attrs] = c.split(';');
      const i = pair.indexOf('=');
      const k = pair.slice(0, i).trim(); const v = decodeURIComponent(pair.slice(i + 1));
      if (attrs.some((a) => a.trim().toLowerCase() === 'max-age=0')) jar.delete(k); else jar.set(k, v);
    }
    const text = await res.text();
    return { status: res.status, location: res.headers.get('location'), text, headers: res.headers };
  }
  const csrfFrom = (html) => /name="_csrf" value="([^"]+)"/.exec(html)?.[1] || /data-csrf="([^"]+)"/.exec(html)?.[1];
  return {
    jar, request, csrfFrom,
    get: (p) => request('GET', p),
    post: (p, opts) => request('POST', p, opts),
    /** GET a page, take its CSRF token, POST the form. */
    async submit(pagePath, actionPath, fields) {
      const page = await request('GET', pagePath);
      return request('POST', actionPath, { form: { _csrf: csrfFrom(page.text), ...fields } });
    },
  };
}

export const signupFields = (o = {}) => ({ businessName: 'Sharma Dental Clinic', name: 'Priya Sharma', email: 'priya@sharmadental.in', password: 'SmileBright2026', ...o });
