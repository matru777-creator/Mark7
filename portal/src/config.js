// Mark7 Portal configuration. Everything comes from environment variables (portal/portal.env in production).
const env = process.env;
const domain = env.MARK7_DOMAIN || 'localhost';
const isLocal = domain === 'localhost';

export const PLANS = {
  starter: { id: 'starter', name: 'Starter', priceInr: 999, blurb: 'For a single shop or clinic getting started on WhatsApp.', features: ['Mark7 Inbox, 2 team seats', 'WhatsApp, Instagram, website chat', '5 Mark7 Flows automations', 'Email support'] },
  growth: { id: 'growth', name: 'Growth', priceInr: 2499, blurb: 'For growing teams that run on leads and follow-ups.', features: ['Everything in Starter', '5 team seats', '25 automations', 'Priority WhatsApp support'], featured: true },
  pro: { id: 'pro', name: 'Pro', priceInr: 4999, blurb: 'For multi-location businesses and agencies.', features: ['Everything in Growth', '15 team seats', 'Unlimited automations', 'Onboarding call'] },
};
export const GST_RATE = 0.18;
export const TRIAL_DAYS = 14;

/** Price breakdown in paise so we never do float maths on money. */
export function priceBreakdown(planId) {
  const plan = PLANS[planId];
  if (!plan) throw new Error(`Unknown plan ${planId}`);
  const basePaise = plan.priceInr * 100;
  const gstPaise = Math.round(basePaise * GST_RATE);
  return { basePaise, gstPaise, totalPaise: basePaise + gstPaise };
}

export const formatInr = (paise) =>
  '₹' + (paise / 100).toLocaleString('en-IN', { minimumFractionDigits: paise % 100 ? 2 : 0, maximumFractionDigits: 2 });

export const config = {
  port: Number(env.PORT || 3000),
  domain,
  baseUrl: env.PORTAL_BASE_URL || (isLocal ? `http://localhost:${env.PORT || 3000}` : `https://app.${domain}`),
  inboxPublicUrl: env.INBOX_PUBLIC_URL || `https://inbox.${domain}`,
  flowsPublicUrl: env.FLOWS_PUBLIC_URL || `https://flows.${domain}`,
  secureCookies: env.PORTAL_SECURE_COOKIES ? env.PORTAL_SECURE_COOKIES === 'true' : !isLocal,
  sessionSecret: env.PORTAL_SESSION_SECRET || '',
  databaseUrl: env.DATABASE_URL || '',
  store: env.PORTAL_STORE || (env.DATABASE_URL ? 'pg' : 'memory'),
  adminEmail: env.MARK7_ADMIN_EMAIL || '',
  // Suspend/reactivate the business's Mark7 Inbox account when its plan lapses/recovers (Platform API, CE).
  enforceInboxBilling: env.PORTAL_ENFORCE_INBOX_BILLING === 'true',
  chatwoot: {
    url: env.CHATWOOT_INTERNAL_URL || 'http://inbox:3000',
    platformToken: env.CHATWOOT_PLATFORM_TOKEN || '',
  },
  razorpay: {
    keyId: env.RAZORPAY_KEY_ID || '',
    keySecret: env.RAZORPAY_KEY_SECRET || '',
    webhookSecret: env.RAZORPAY_WEBHOOK_SECRET || '',
    planIds: { starter: env.RAZORPAY_PLAN_STARTER || '', growth: env.RAZORPAY_PLAN_GROWTH || '', pro: env.RAZORPAY_PLAN_PRO || '' },
  },
  smtp: {
    host: env.SMTP_HOST || '',
    port: Number(env.SMTP_PORT || 587),
    user: env.SMTP_USERNAME || '',
    pass: env.SMTP_PASSWORD || '',
    from: env.MAIL_FROM || 'Mark7 <no-reply@localhost>',
  },
};

export const billingConfigured = (c = config) => Boolean(c.razorpay.keyId && c.razorpay.keySecret);
