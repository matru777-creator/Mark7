// In-memory store with the same interface as pg.js. Used by tests and `npm run dev`. Not for production.
import { EmailTakenError } from './fields.js';

export function createMemoryStore() {
  let seq = 0;
  const businesses = new Map(), users = new Map(), sessions = new Map(), resets = new Map(), events = new Set(), kv = new Map();
  const clone = (o) => (o ? structuredClone(o) : null);
  return {
    kind: 'memory',
    async init() {},
    async close() {},
    async createBusinessWithOwner({ businessName, name, email, passwordHash, trialEndsAt }) {
      if ([...users.values()].some((u) => u.email === email)) throw new EmailTakenError();
      const business = { id: ++seq, name: businessName, plan: null, planStatus: 'trialing', trialEndsAt, rzpSubscriptionId: null,
        currentPeriodEnd: null, inboxAccountId: null, inboxUserId: null, inboxStatus: 'pending', inboxError: null,
        flowsRequestedAt: null, createdAt: new Date() };
      const user = { id: ++seq, businessId: business.id, name, email, passwordHash, createdAt: new Date() };
      businesses.set(business.id, business); users.set(user.id, user);
      return { business: clone(business), user: clone(user) };
    },
    async getUserByEmail(email) { return clone([...users.values()].find((u) => u.email === email)); },
    async getUserById(id) { return clone(users.get(Number(id))); },
    async getBusiness(id) { return clone(businesses.get(Number(id))); },
    async findBusinessBySubscription(subId) { return clone([...businesses.values()].find((b) => b.rzpSubscriptionId === subId)); },
    async updateBusiness(id, patch) { const b = businesses.get(Number(id)); if (b) Object.assign(b, patch); return clone(b); },
    async updatePassword(userId, passwordHash) { const u = users.get(Number(userId)); if (u) u.passwordHash = passwordHash; },
    async createSession({ tokenHash, userId, expiresAt }) { sessions.set(tokenHash, { userId, expiresAt }); },
    async getSession(tokenHash) {
      const s = sessions.get(tokenHash);
      if (!s || s.expiresAt <= new Date()) return null;
      return clone(s);
    },
    async deleteSession(tokenHash) { sessions.delete(tokenHash); },
    async deleteUserSessions(userId) { for (const [k, s] of sessions) if (s.userId === Number(userId)) sessions.delete(k); },
    async createReset({ tokenHash, userId, expiresAt }) { resets.set(tokenHash, { userId, expiresAt, usedAt: null }); },
    async consumeReset(tokenHash) {
      const r = resets.get(tokenHash);
      if (!r || r.usedAt || r.expiresAt <= new Date()) return null;
      r.usedAt = new Date();
      return r.userId;
    },
    async markWebhookEvent(id) { if (events.has(id)) return false; events.add(id); return true; },
    async getKv(k) { return kv.get(k) ?? null; },
    async setKv(k, v) { kv.set(k, String(v)); },
  };
}
