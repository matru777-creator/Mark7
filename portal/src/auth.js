// Authentication primitives: password hashing, input validation, opaque tokens, CSRF, rate limiting.
import bcrypt from 'bcryptjs';
import crypto from 'node:crypto';

// Cost 11: roughly 150-250 ms per hash on an Ampere A1 core. Pure-JS bcrypt avoids native builds on arm64/alpine.
export const BCRYPT_COST = 11;
export const SESSION_TTL_MS = 30 * 24 * 3600 * 1000;
export const RESET_TTL_MS = 60 * 60 * 1000;

export const hashPassword = (plain) => bcrypt.hash(plain, BCRYPT_COST);
export const verifyPassword = async (plain, hash) => {
  if (!hash || typeof plain !== 'string') return false;
  return bcrypt.compare(plain, hash);
};
// A real hash used to equalise timing when the email is unknown.
const DUMMY_HASH = bcrypt.hashSync('mark7-timing-equaliser', 4);
export const burnTime = (plain) => bcrypt.compare(String(plain || ''), DUMMY_HASH);

export function normaliseEmail(email) {
  return String(email || '').trim().toLowerCase();
}
export function validateEmail(email) {
  const e = normaliseEmail(email);
  return e.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(e);
}
/** Returns an error string, or null when the password is acceptable. */
export function passwordProblem(pw) {
  if (typeof pw !== 'string' || pw.length < 10) return 'Use at least 10 characters.';
  if (pw.length > 72) return 'Use at most 72 characters.'; // bcrypt ignores bytes past 72
  if (!/[a-zA-Z]/.test(pw) || !/[0-9]/.test(pw)) return 'Mix letters and at least one number.';
  return null;
}
export function validateSignup({ businessName, name, email, password }) {
  const errors = {};
  if (!businessName || String(businessName).trim().length < 2) errors.businessName = 'Enter your business name.';
  if (String(businessName || '').length > 120) errors.businessName = 'Keep it under 120 characters.';
  if (!name || String(name).trim().length < 2) errors.name = 'Enter your name.';
  if (!validateEmail(email)) errors.email = 'Enter a valid email address.';
  const pw = passwordProblem(password);
  if (pw) errors.password = pw;
  return errors;
}

export const randomToken = (bytes = 32) => crypto.randomBytes(bytes).toString('base64url');
/** Session and reset tokens are stored only as SHA-256 hashes, so a DB leak does not leak live tokens. */
export const hashToken = (token) => crypto.createHash('sha256').update(String(token)).digest('hex');

export function safeEqual(a, b) {
  const ab = Buffer.from(String(a ?? ''));
  const bb = Buffer.from(String(b ?? ''));
  return ab.length === bb.length && crypto.timingSafeEqual(ab, bb);
}

// ---- CSRF: signed double-submit token (OWASP). The cookie holds a random value; forms carry HMAC(secret, value).
export function csrfTokenFor(cookieValue, secret) {
  return crypto.createHmac('sha256', secret).update(`csrf:${cookieValue}`).digest('base64url');
}
export function verifyCsrf(cookieValue, submitted, secret) {
  if (!cookieValue || !submitted || !secret) return false;
  return safeEqual(csrfTokenFor(cookieValue, secret), submitted);
}

/** A password that satisfies Chatwoot's Devise rules (upper, lower, digit, special). The user never sees it: they enter via SSO. */
export function chatwootPassword() {
  return `M7-${randomToken(18)}a1Z!`;
}

// ---- Tiny fixed-window rate limiter (in memory; one portal container is the MVP topology).
export function createRateLimiter({ limit, windowMs, now = () => Date.now() }) {
  const hits = new Map();
  return {
    hit(key) {
      const t = now();
      const h = hits.get(key);
      if (!h || t - h.start >= windowMs) { hits.set(key, { start: t, count: 1 }); return true; }
      h.count += 1;
      if (hits.size > 10000) for (const [k, v] of hits) if (t - v.start >= windowMs) hits.delete(k);
      return h.count <= limit;
    },
    reset(key) { hits.delete(key); },
  };
}

// ---- Cookies
export function parseCookies(header) {
  const out = {};
  for (const part of String(header || '').split(';')) {
    const i = part.indexOf('=');
    if (i < 0) continue;
    const k = part.slice(0, i).trim();
    if (k) { try { out[k] = decodeURIComponent(part.slice(i + 1).trim()); } catch { /* ignore malformed */ } }
  }
  return out;
}
export function serializeCookie(name, value, { maxAgeSec, secure, httpOnly = true, sameSite = 'Lax', path = '/' } = {}) {
  const parts = [`${name}=${encodeURIComponent(value)}`, `Path=${path}`, `SameSite=${sameSite}`];
  if (httpOnly) parts.push('HttpOnly');
  if (secure) parts.push('Secure');
  if (maxAgeSec !== undefined) parts.push(`Max-Age=${maxAgeSec}`);
  return parts.join('; ');
}
