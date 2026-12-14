// Plan/trial gating and Razorpay event handling (pure logic, store + clients injected).
import { PLANS, priceBreakdown } from './config.js';
import { mapSubscriptionStatus, SUBSCRIPTION_EVENTS } from './razorpay.js';

const PAID = new Set(['active', 'authenticated']);
const DAY = 86400000;

/**
 * What the business may use right now.
 * kind: trial | paid | grace | locked.  `full` means Inbox and Flows buttons are enabled.
 */
export function accessState(b, now = new Date()) {
  const trialMsLeft = new Date(b.trialEndsAt) - now;
  const trialDaysLeft = Math.max(0, Math.ceil(trialMsLeft / DAY));
  if (PAID.has(b.planStatus)) return { kind: 'paid', full: true, trialDaysLeft, label: b.planStatus === 'authenticated' ? 'Subscribed, first charge after trial' : 'Active' };
  if (b.planStatus === 'past_due') return { kind: 'grace', full: true, trialDaysLeft, label: 'Payment retrying' };
  if (trialMsLeft > 0) return { kind: 'trial', full: true, trialDaysLeft, label: `Free trial, ${trialDaysLeft} day${trialDaysLeft === 1 ? '' : 's'} left` };
  const label = { halted: 'Payment failed', cancelled: 'Cancelled', paused: 'Paused' }[b.planStatus] || 'Trial ended';
  return { kind: 'locked', full: false, trialDaysLeft: 0, label };
}

/** Get (or lazily create and cache) the Razorpay plan id for one of our plans. */
export async function ensureRazorpayPlan({ planId, store, rzp, configuredIds = {} }) {
  if (configuredIds[planId]) return configuredIds[planId];
  const key = `razorpay_plan:${planId}`;
  const cached = await store.getKv(key);
  if (cached) return cached;
  const { totalPaise } = priceBreakdown(planId);
  const plan = await rzp.createPlan({ name: `Mark7 ${PLANS[planId].name}`, amountPaise: totalPaise, description: `Mark7 ${PLANS[planId].name}, monthly, incl. 18% GST` });
  await store.setKv(key, plan.id);
  return plan.id;
}

/** Start time for a new subscription: the end of the trial if it is still more than 10 minutes away (unix seconds). */
export function subscriptionStartAt(business, now = new Date()) {
  const end = new Date(business.trialEndsAt);
  return end - now > 10 * 60000 ? Math.floor(end / 1000) : undefined;
}

/**
 * Apply a verified Razorpay webhook payload. Returns a short string describing what happened.
 * Idempotency: callers pass a unique event id (x-razorpay-event-id header) checked via store.markWebhookEvent.
 */
export async function applyWebhookEvent({ payload, store, onStatusChange }) {
  if (!SUBSCRIPTION_EVENTS.has(payload?.event)) return 'ignored';
  const sub = payload?.payload?.subscription?.entity;
  if (!sub?.id) return 'ignored: no subscription';
  let business = await store.findBusinessBySubscription(sub.id);
  if (!business && sub.notes?.business_id) {
    const candidate = await store.getBusiness(Number(sub.notes.business_id));
    if (candidate && !candidate.rzpSubscriptionId) business = candidate;
  }
  if (!business) return 'ignored: unknown subscription';
  const planStatus = mapSubscriptionStatus(sub.status);
  const patch = { planStatus, rzpSubscriptionId: sub.id };
  if (sub.notes?.mark7_plan && PLANS[sub.notes.mark7_plan]) patch.plan = sub.notes.mark7_plan;
  if (sub.current_end) patch.currentPeriodEnd = new Date(sub.current_end * 1000);
  const updated = await store.updateBusiness(business.id, patch);
  if (onStatusChange && business.planStatus !== planStatus) await onStatusChange(updated, business.planStatus);
  return `business ${business.id}: ${business.planStatus} -> ${planStatus}`;
}
