// Razorpay Subscriptions: REST client + signature checks. Docs:
//   Plans:          POST /v1/plans   { period, interval, item: { name, amount (paise), currency } }
//   Subscriptions:  POST /v1/subscriptions { plan_id, total_count, quantity, customer_notify, start_at?, notes }
//   Checkout success handler gives razorpay_payment_id, razorpay_subscription_id, razorpay_signature where
//     signature = HMAC_SHA256(payment_id + "|" + subscription_id, key_secret)
//   Webhooks: header X-Razorpay-Signature = HMAC_SHA256(raw request body, webhook secret)
import crypto from 'node:crypto';
import { safeEqual } from './auth.js';

const hmacHex = (secret, data) => crypto.createHmac('sha256', secret).update(data).digest('hex');

export function verifyWebhookSignature(rawBody, signature, secret) {
  if (!secret || !signature || rawBody == null) return false;
  return safeEqual(hmacHex(secret, Buffer.isBuffer(rawBody) ? rawBody : Buffer.from(String(rawBody))), signature);
}
export function verifyCheckoutSignature({ paymentId, subscriptionId, signature }, keySecret) {
  if (!keySecret || !paymentId || !subscriptionId || !signature) return false;
  return safeEqual(hmacHex(keySecret, `${paymentId}|${subscriptionId}`), signature);
}

/** Razorpay subscription status -> Mark7 plan status. */
export function mapSubscriptionStatus(rzpStatus) {
  switch (rzpStatus) {
    case 'active': return 'active';
    case 'authenticated': return 'authenticated'; // card/UPI mandate set; first charge at start_at (end of trial)
    case 'pending': return 'past_due';
    case 'halted': return 'halted';
    case 'cancelled': case 'completed': case 'expired': return 'cancelled';
    case 'paused': return 'paused';
    default: return 'created';
  }
}
/** Which webhook events we act on, and the status they imply. */
export const SUBSCRIPTION_EVENTS = new Set([
  'subscription.authenticated', 'subscription.activated', 'subscription.charged', 'subscription.pending',
  'subscription.halted', 'subscription.cancelled', 'subscription.completed', 'subscription.paused', 'subscription.resumed',
  'subscription.updated',
]);

export function createRazorpayClient({ keyId, keySecret, fetchImpl = globalThis.fetch, baseUrl = 'https://api.razorpay.com' }) {
  const configured = Boolean(keyId && keySecret);
  const auth = 'Basic ' + Buffer.from(`${keyId}:${keySecret}`).toString('base64');
  async function call(method, path, body) {
    if (!configured) throw new Error('Billing is not configured');
    const res = await fetchImpl(`${baseUrl}${path}`, {
      method, headers: { Authorization: auth, 'Content-Type': 'application/json' },
      body: body ? JSON.stringify(body) : undefined, signal: AbortSignal.timeout(15000),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(`Razorpay ${method} ${path}: ${data?.error?.description || res.status}`);
    return data;
  }
  return {
    configured,
    keyId,
    createPlan: ({ name, amountPaise, description }) =>
      call('POST', '/v1/plans', { period: 'monthly', interval: 1, item: { name, amount: amountPaise, currency: 'INR', description } }),
    createSubscription: ({ planId, startAt, notes }) =>
      call('POST', '/v1/subscriptions', {
        plan_id: planId, total_count: 120, quantity: 1, customer_notify: 1,
        ...(startAt ? { start_at: startAt } : {}), notes,
      }),
    fetchSubscription: (id) => call('GET', `/v1/subscriptions/${encodeURIComponent(id)}`),
    cancelSubscription: (id) => call('POST', `/v1/subscriptions/${encodeURIComponent(id)}/cancel`, { cancel_at_cycle_end: 1 }),
  };
}
