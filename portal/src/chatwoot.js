// Mark7 Inbox provisioning through the Chatwoot Platform API (Community Edition, MIT, app/controllers/platform).
// Verified against chatwoot v4.20.3 source:
//   POST /platform/api/v1/accounts                         -> { id, name, ... }
//   POST /platform/api/v1/users                            -> { id, email, ... }  (skips email confirmation)
//   POST /platform/api/v1/accounts/:id/account_users       -> { account_id, user_id, role }
//   GET  /platform/api/v1/users/:id/login                  -> { url }  one-time SSO link, valid 5 minutes
//   PATCH /platform/api/v1/accounts/:id { status }          -> active | suspended
// Auth header: api_access_token: <Platform App token>. A platform app can only touch objects it created.
import { chatwootPassword } from './auth.js';

export class ChatwootError extends Error {
  constructor(message, status, body) { super(message); this.status = status; this.body = body; }
}

export function createChatwootClient({ baseUrl, token, fetchImpl = globalThis.fetch, timeoutMs = 15000 }) {
  const configured = Boolean(baseUrl && token);

  async function call(method, path, body) {
    if (!configured) throw new ChatwootError('Mark7 Inbox provisioning is not configured (CHATWOOT_PLATFORM_TOKEN missing).', 0);
    const res = await fetchImpl(`${baseUrl.replace(/\/$/, '')}${path}`, {
      method,
      headers: { 'Content-Type': 'application/json', Accept: 'application/json', api_access_token: token },
      body: body ? JSON.stringify(body) : undefined,
      signal: AbortSignal.timeout(timeoutMs),
    });
    const text = await res.text();
    let data = null;
    try { data = text ? JSON.parse(text) : null; } catch { data = { raw: text.slice(0, 300) }; }
    if (!res.ok) {
      const msg = data?.error || data?.message || `HTTP ${res.status}`;
      throw new ChatwootError(`Mark7 Inbox ${method} ${path} failed: ${msg}`, res.status, data);
    }
    return data;
  }

  return {
    configured,
    createAccount: (name) => call('POST', '/platform/api/v1/accounts', { name, locale: 'en' }),
    createUser: ({ name, email, password }) =>
      call('POST', '/platform/api/v1/users', { name, email, password, custom_attributes: { source: 'mark7-portal' } }),
    addAccountUser: (accountId, userId, role = 'administrator') =>
      call('POST', `/platform/api/v1/accounts/${accountId}/account_users`, { user_id: userId, role }),
    // Account.status enum in CE: active | suspended (app/models/account.rb). Suspended accounts cannot be used.
    setAccountStatus: (accountId, status) => call('PATCH', `/platform/api/v1/accounts/${accountId}`, { status }),
    ssoLink: async (userId) => {
      const data = await call('GET', `/platform/api/v1/users/${userId}/login`);
      if (!data?.url) throw new ChatwootError('Mark7 Inbox returned no SSO url', 200, data);
      return data.url;
    },

    /**
     * Idempotent-ish provisioning: reuses ids already stored on the business so a retry only does the missing steps.
     * Returns { accountId, userId }.
     */
    async provisionBusiness({ businessName, ownerName, ownerEmail, existing = {} }) {
      let accountId = existing.accountId;
      let userId = existing.userId;
      try {
        if (!accountId) accountId = (await this.createAccount(businessName)).id;
        if (!userId) {
          try {
            userId = (await this.createUser({ name: ownerName, email: ownerEmail, password: chatwootPassword() })).id;
          } catch (e) {
            // Chatwoot returns 401 "Non permissible resource" when the email already exists but was not made by this app.
            if (e.status === 401) throw new ChatwootError('This email already has a Mark7 Inbox login created outside the portal. Ask Mark7 support to link it.', 409, e.body);
            throw e;
          }
        }
        await this.addAccountUser(accountId, userId, 'administrator');
        return { accountId, userId };
      } catch (e) {
        e.partial = { accountId, userId }; // caller stores these so a retry does not create a duplicate account
        throw e;
      }
    },
  };
}
