// PostgreSQL store (production). Uses the portal-db container.
import fs from 'node:fs';
import pg from 'pg';
import { BUSINESS_FIELDS, EmailTakenError } from './fields.js';

const SCHEMA = fs.readFileSync(new URL('./schema.sql', import.meta.url), 'utf8');
pg.types.setTypeParser(20, (v) => Number(v)); // BIGINT ids fit comfortably in a JS number

const COLUMN_TO_FIELD = Object.fromEntries(Object.entries(BUSINESS_FIELDS).map(([f, c]) => [c, f]));
const toBusiness = (row) => row && Object.fromEntries(Object.entries(row).map(([c, v]) => [COLUMN_TO_FIELD[c] || c, v]));
const toUser = (r) => r && { id: r.id, businessId: r.business_id, name: r.name, email: r.email, passwordHash: r.password_hash, createdAt: r.created_at };

export function createPgStore(connectionString) {
  const pool = new pg.Pool({ connectionString, max: 5, idleTimeoutMillis: 30000 });
  const q = (text, params) => pool.query(text, params);
  return {
    kind: 'pg',
    async init(retries = 20) {
      for (let i = 1; ; i++) {
        try { await q(SCHEMA); return; } catch (e) {
          if (i >= retries) throw e;
          console.log(`[portal] waiting for database (${e.code || e.message})`);
          await new Promise((r) => setTimeout(r, 2000));
        }
      }
    },
    close: () => pool.end(),
    async createBusinessWithOwner({ businessName, name, email, passwordHash, trialEndsAt }) {
      const client = await pool.connect();
      try {
        await client.query('BEGIN');
        const b = await client.query('INSERT INTO businesses (name, trial_ends_at) VALUES ($1, $2) RETURNING *', [businessName, trialEndsAt]);
        const u = await client.query('INSERT INTO users (business_id, name, email, password_hash) VALUES ($1,$2,$3,$4) RETURNING *',
          [b.rows[0].id, name, email, passwordHash]);
        await client.query('COMMIT');
        return { business: toBusiness(b.rows[0]), user: toUser(u.rows[0]) };
      } catch (e) {
        await client.query('ROLLBACK').catch(() => {});
        if (e.code === '23505') throw new EmailTakenError();
        throw e;
      } finally { client.release(); }
    },
    async getUserByEmail(email) { return toUser((await q('SELECT * FROM users WHERE email=$1', [email])).rows[0]); },
    async getUserById(id) { return toUser((await q('SELECT * FROM users WHERE id=$1', [id])).rows[0]); },
    async getBusiness(id) { return toBusiness((await q('SELECT * FROM businesses WHERE id=$1', [id])).rows[0]); },
    async findBusinessBySubscription(subId) {
      return toBusiness((await q('SELECT * FROM businesses WHERE rzp_subscription_id=$1', [subId])).rows[0]);
    },
    async updateBusiness(id, patch) {
      const keys = Object.keys(patch).filter((k) => BUSINESS_FIELDS[k]);
      if (!keys.length) return this.getBusiness(id);
      const sets = keys.map((k, i) => `${BUSINESS_FIELDS[k]}=$${i + 2}`).join(', ');
      const r = await q(`UPDATE businesses SET ${sets} WHERE id=$1 RETURNING *`, [id, ...keys.map((k) => patch[k])]);
      return toBusiness(r.rows[0]);
    },
    async updatePassword(userId, hash) { await q('UPDATE users SET password_hash=$2 WHERE id=$1', [userId, hash]); },
    async createSession({ tokenHash, userId, expiresAt }) {
      await q('INSERT INTO sessions (token_hash, user_id, expires_at) VALUES ($1,$2,$3)', [tokenHash, userId, expiresAt]);
      if (Math.random() < 0.02) await q('DELETE FROM sessions WHERE expires_at < now()');
    },
    async getSession(tokenHash) {
      const r = (await q('SELECT user_id, expires_at FROM sessions WHERE token_hash=$1 AND expires_at > now()', [tokenHash])).rows[0];
      return r ? { userId: r.user_id, expiresAt: r.expires_at } : null;
    },
    async deleteSession(tokenHash) { await q('DELETE FROM sessions WHERE token_hash=$1', [tokenHash]); },
    async deleteUserSessions(userId) { await q('DELETE FROM sessions WHERE user_id=$1', [userId]); },
    async createReset({ tokenHash, userId, expiresAt }) {
      await q('INSERT INTO password_resets (token_hash, user_id, expires_at) VALUES ($1,$2,$3)', [tokenHash, userId, expiresAt]);
    },
    async consumeReset(tokenHash) {
      const r = await q('UPDATE password_resets SET used_at=now() WHERE token_hash=$1 AND used_at IS NULL AND expires_at > now() RETURNING user_id', [tokenHash]);
      return r.rows[0]?.user_id ?? null;
    },
    async markWebhookEvent(id) {
      const r = await q('INSERT INTO webhook_events (id) VALUES ($1) ON CONFLICT DO NOTHING RETURNING id', [id]);
      return r.rowCount === 1;
    },
    async getKv(k) { return (await q('SELECT v FROM kv WHERE k=$1', [k])).rows[0]?.v ?? null; },
    async setKv(k, v) { await q('INSERT INTO kv (k, v) VALUES ($1,$2) ON CONFLICT (k) DO UPDATE SET v=EXCLUDED.v', [k, String(v)]); },
  };
}
