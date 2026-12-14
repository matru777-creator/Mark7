// Server-rendered HTML. Every interpolated value goes through esc().
import { PLANS, GST_RATE, TRIAL_DAYS, priceBreakdown, formatInr } from './config.js';

export const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

const FONTS = '<link rel="preconnect" href="https://fonts.googleapis.com"><link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>'
  + '<link href="https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600&family=Space+Grotesk:wght@500;700&display=swap" rel="stylesheet">';

function layout({ title, body, bodyClass = '', scripts = '' }) {
  return `<!doctype html><html lang="en-IN"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<meta name="theme-color" content="#0A0B14"><title>${esc(title)} · Mark7</title>
<link rel="icon" href="/static/mark.svg" type="image/svg+xml">${FONTS}
<link rel="stylesheet" href="/static/styles.css"></head>
<body class="${bodyClass}">${body}${scripts}</body></html>`;
}

const field = ({ name, label, type = 'text', value = '', error, autocomplete, hint, attrs = '' }) => `
  <label class="field${error ? ' has-error' : ''}"><span class="field-label">${esc(label)}</span>
    <input name="${name}" type="${type}" value="${esc(value)}" ${autocomplete ? `autocomplete="${autocomplete}"` : ''} ${attrs} required>
    ${error ? `<span class="field-error">${esc(error)}</span>` : hint ? `<span class="field-hint">${esc(hint)}</span>` : ''}
  </label>`;

const notice = (n) => (n ? `<div class="notice notice-${esc(n.kind || 'info')}" role="status">${esc(n.text)}</div>` : '');

function authShell({ title, heading, sub, form, foot }) {
  const body = `
  <main class="auth">
    <section class="auth-brand" aria-hidden="true">
      <img class="auth-logo" src="/static/logo-dark.svg" alt="">
      <svg class="signal" viewBox="0 0 140 110"><polyline class="signal-line" points="10,104 10,10 46,58 82,10 118,10 78,104"/><line class="signal-stem" x1="118" y1="10" x2="78" y2="104"/></svg>
      <div class="auth-pitch">
        <p class="eyebrow">Mark7 Growth Stack</p>
        <h2>Every lead, every chat, every follow-up. One connected system.</h2>
        <ul class="auth-points"><li>WhatsApp, Instagram and website chat in one inbox</li><li>Automations that follow up while you sleep</li><li>${TRIAL_DAYS}-day free trial. No card to start.</li></ul>
      </div>
    </section>
    <section class="auth-panel">
      <img class="auth-logo-mobile" src="/static/logo.svg" alt="Mark7">
      <div class="auth-card">
        <h1>${esc(heading)}</h1>${sub ? `<p class="lede">${sub}</p>` : ''}
        ${form}
      </div>
      <p class="auth-foot">${foot || ''}</p>
    </section>
  </main>`;
  return layout({ title, body, bodyClass: 'paper' });
}

export function signupPage({ csrf, values = {}, errors = {}, flash }) {
  return authShell({
    title: 'Start your free trial', heading: 'Start your free trial',
    sub: `${TRIAL_DAYS} days of Mark7 Inbox and Flows. Set up in about a minute.`,
    form: `${notice(flash)}${errors._ ? notice({ kind: 'error', text: errors._ }) : ''}
      <form method="post" action="/signup" class="stack" novalidate>
        <input type="hidden" name="_csrf" value="${esc(csrf)}">
        ${field({ name: 'businessName', label: 'Business name', value: values.businessName, error: errors.businessName, autocomplete: 'organization', attrs: 'maxlength="120"' })}
        ${field({ name: 'name', label: 'Your name', value: values.name, error: errors.name, autocomplete: 'name', attrs: 'maxlength="80"' })}
        ${field({ name: 'email', label: 'Work email', type: 'email', value: values.email, error: errors.email, autocomplete: 'email' })}
        ${field({ name: 'password', label: 'Password', type: 'password', error: errors.password, autocomplete: 'new-password', hint: 'At least 10 characters, with a number.', attrs: 'minlength="10" maxlength="72"' })}
        <button class="btn btn-primary btn-block" type="submit">Create my workspace</button>
      </form>`,
    foot: 'Already on Mark7? <a href="/login">Sign in</a>',
  });
}

export function loginPage({ csrf, email = '', error, flash }) {
  return authShell({
    title: 'Sign in', heading: 'Welcome back', sub: 'Sign in to your Mark7 workspace.',
    form: `${notice(flash)}${error ? notice({ kind: 'error', text: error }) : ''}
      <form method="post" action="/login" class="stack" novalidate>
        <input type="hidden" name="_csrf" value="${esc(csrf)}">
        ${field({ name: 'email', label: 'Email', type: 'email', value: email, autocomplete: 'email' })}
        ${field({ name: 'password', label: 'Password', type: 'password', autocomplete: 'current-password' })}
        <button class="btn btn-primary btn-block" type="submit">Sign in</button>
      </form><p class="aside"><a href="/forgot">Forgot your password?</a></p>`,
    foot: 'New to Mark7? <a href="/signup">Start a free trial</a>',
  });
}

export function forgotPage({ csrf, sent, flash }) {
  return authShell({
    title: 'Reset password', heading: 'Reset your password',
    sub: sent ? 'If that email has a Mark7 account, a reset link is on its way. It works for one hour.' : 'We will email you a link to choose a new one.',
    form: sent ? '<a class="btn btn-ghost btn-block" href="/login">Back to sign in</a>' : `${notice(flash)}
      <form method="post" action="/forgot" class="stack" novalidate>
        <input type="hidden" name="_csrf" value="${esc(csrf)}">
        ${field({ name: 'email', label: 'Email', type: 'email', autocomplete: 'email' })}
        <button class="btn btn-primary btn-block" type="submit">Send reset link</button>
      </form>`,
    foot: '<a href="/login">Back to sign in</a>',
  });
}

export function resetPage({ csrf, token, error }) {
  return authShell({
    title: 'Choose a new password', heading: 'Choose a new password', sub: 'This signs you out everywhere else.',
    form: `${error ? notice({ kind: 'error', text: error }) : ''}
      <form method="post" action="/reset" class="stack" novalidate>
        <input type="hidden" name="_csrf" value="${esc(csrf)}"><input type="hidden" name="token" value="${esc(token)}">
        ${field({ name: 'password', label: 'New password', type: 'password', autocomplete: 'new-password', hint: 'At least 10 characters, with a number.', attrs: 'minlength="10" maxlength="72"' })}
        <button class="btn btn-primary btn-block" type="submit">Save password</button>
      </form>`,
  });
}

function appShell({ title, user, business, csrf, active, content, scripts }) {
  const nav = [['dashboard', '/dashboard', 'Overview'], ['billing', '/billing', 'Plan & billing']]
    .map(([k, href, label]) => `<a href="${href}" class="${k === active ? 'is-active' : ''}">${label}</a>`).join('');
  const body = `
  <header class="topbar">
    <a href="/dashboard" class="topbar-logo"><img src="/static/logo-dark.svg" alt="Mark7"></a>
    <nav class="topnav">${nav}</nav>
    <div class="topbar-user">
      <span class="avatar" aria-hidden="true">${esc((user.name || '?').trim().charAt(0).toUpperCase())}</span>
      <form method="post" action="/logout"><input type="hidden" name="_csrf" value="${esc(csrf)}"><button class="linkish" type="submit">Sign out</button></form>
    </div>
  </header>
  <main class="app" data-csrf="${esc(csrf)}">
    <div class="app-head"><p class="eyebrow">${esc(business.name)}</p><h1>${esc(title)}</h1></div>
    ${content}
  </main>`;
  return layout({ title, body, bodyClass: 'paper app-body', scripts });
}

const statusPill = (access) => `<span class="pill pill-${access.kind}">${esc(access.label)}</span>`;

export function dashboardPage({ user, business, access, csrf, flash, inboxConfigured, billingReady, urls }) {
  const plan = business.plan ? PLANS[business.plan] : null;
  const locked = !access.full;
  const inboxCard = (() => {
    if (locked) return `<p class="muted">Your trial has ended. Choose a plan to open Mark7 Inbox again.</p><a class="btn btn-primary" href="/billing">Choose a plan</a>`;
    if (business.inboxStatus === 'ready') return `<p class="muted">Your team inbox for WhatsApp, Instagram, Facebook, email and website chat.</p>
      <form method="post" action="/go/inbox" target="_blank"><input type="hidden" name="_csrf" value="${esc(csrf)}"><button class="btn btn-primary" type="submit">Open Inbox <span aria-hidden="true">→</span></button></form>`;
    if (business.inboxStatus === 'error') return `<p class="muted">We could not finish setting up your inbox${business.inboxError ? `: ${esc(business.inboxError)}` : '.'}</p>
      <form method="post" action="/inbox/retry"><input type="hidden" name="_csrf" value="${esc(csrf)}"><button class="btn btn-ghost" type="submit">Try setup again</button></form>`;
    if (!inboxConfigured) return `<p class="muted">Inbox provisioning is not switched on for this server yet. Your Mark7 admin will finish it; you can also sign in directly.</p><a class="btn btn-ghost" href="${esc(urls.inbox)}/app/login" target="_blank" rel="noopener">Go to Inbox sign-in</a>`;
    return `<p class="muted">Setting up your inbox…</p><form method="post" action="/inbox/retry"><input type="hidden" name="_csrf" value="${esc(csrf)}"><button class="btn btn-ghost" type="submit">Finish setup</button></form>`;
  })();
  const flowsCard = locked
    ? `<p class="muted">Choose a plan to keep your automations running.</p>`
    : business.flowsRequestedAt
      ? `<p class="muted">Access requested. Your Mark7 admin sends an invitation to <strong>${esc(user.email)}</strong>; accept it to set your Flows password. After that, sign in below.</p><a class="btn btn-ghost" href="${esc(urls.flows)}" target="_blank" rel="noopener">Open Flows <span aria-hidden="true">→</span></a>`
      : `<p class="muted">No-code automations: lead routing, follow-ups, Google Sheets, CRMs. Flows has its own sign-in for now.</p>
        <form method="post" action="/flows/request"><input type="hidden" name="_csrf" value="${esc(csrf)}"><button class="btn btn-primary" type="submit">Request Flows access</button></form>`;

  const content = `${notice(flash)}
  <section class="hero-card">
    <div><p class="eyebrow on-dark">Workspace</p><h2>${esc(business.name)}</h2>
      <p class="on-dark-muted">Signed in as ${esc(user.email)}</p></div>
    <div class="hero-stats">
      <div><span class="stat-label">Plan</span><span class="stat-value">${plan ? esc(plan.name) : 'Trial'}</span></div>
      <div><span class="stat-label">Status</span>${statusPill(access)}</div>
      ${access.kind === 'trial' ? `<div><span class="stat-label">Trial</span><span class="stat-value mono">${access.trialDaysLeft}d</span><progress class="meter" max="${TRIAL_DAYS}" value="${access.trialDaysLeft}" aria-label="Trial days left"></progress></div>` : ''}
    </div>
    ${access.kind !== 'paid' ? `<a class="btn btn-coral" href="/billing">${locked ? 'Choose a plan' : 'Pick your plan'}</a>` : ''}
  </section>
  <section class="grid">
    <article class="card"><div class="card-head"><span class="card-icon ic-inbox" aria-hidden="true"></span><h3>Mark7 Inbox</h3></div>${inboxCard}</article>
    <article class="card"><div class="card-head"><span class="card-icon ic-flows" aria-hidden="true"></span><h3>Mark7 Flows</h3></div>${flowsCard}</article>
    <article class="card card-wide">
      <div class="card-head"><span class="card-icon ic-wa" aria-hidden="true"></span><h3>Connect WhatsApp Cloud API</h3><span class="pill pill-trial">About 20 min</span></div>
      <ol class="steps">
        <li><strong>Create a Meta app.</strong> At developers.facebook.com choose type <em>Business</em> and add the <em>WhatsApp</em> product.</li>
        <li><strong>Add your number.</strong> Verify the business phone number (it cannot be on the WhatsApp app at the same time) and note the Phone Number ID and WhatsApp Business Account ID.</li>
        <li><strong>Create a permanent token.</strong> In Business Settings → System Users, add an admin user, assign the app, and generate a token with <span class="mono">whatsapp_business_messaging</span> and <span class="mono">whatsapp_business_management</span>.</li>
        <li><strong>Add the inbox.</strong> In Mark7 Inbox: Settings → Inboxes → Add Inbox → WhatsApp → WhatsApp Cloud. Paste the two IDs and the token.</li>
        <li><strong>Point Meta at Mark7.</strong> Copy the inbox's Webhook URL and Verify Token into Meta → WhatsApp → Configuration and subscribe to <span class="mono">messages</span>.</li>
        <li><strong>Test it.</strong> Message the number from your phone. It lands in your inbox within seconds.</li>
      </ol>
      <p class="fine">Meta bills conversation fees directly to your Meta business account. Marketing templates need Meta approval first.</p>
    </article>
  </section>
  ${!billingReady ? '<p class="fine">Billing is not configured on this server yet.</p>' : ''}`;
  return appShell({ title: 'Overview', user, business, csrf, active: 'dashboard', content });
}

export function billingPage({ user, business, access, csrf, flash, billingReady, keyId }) {
  const cards = Object.values(PLANS).map((p) => {
    const { basePaise, gstPaise, totalPaise } = priceBreakdown(p.id);
    const current = business.plan === p.id && ['active', 'authenticated', 'past_due'].includes(business.planStatus);
    return `<article class="plan${p.featured ? ' plan-featured' : ''}${current ? ' plan-current' : ''}">
      ${p.featured ? '<span class="plan-flag">Most chosen</span>' : ''}
      <h3>${esc(p.name)}</h3><p class="muted">${esc(p.blurb)}</p>
      <p class="price"><span class="price-amt">${formatInr(basePaise)}</span><span class="price-per">/month</span></p>
      <p class="price-tax">+ ${Math.round(GST_RATE * 100)}% GST ${formatInr(gstPaise)} · <strong>${formatInr(totalPaise)}</strong> billed monthly</p>
      <ul class="ticks">${p.features.map((f) => `<li>${esc(f)}</li>`).join('')}</ul>
      ${current ? '<span class="btn btn-ghost btn-block is-static">Your plan</span>'
        : billingReady ? `<button class="btn ${p.featured ? 'btn-primary' : 'btn-ghost'} btn-block" data-plan="${p.id}" type="button">${access.kind === 'trial' ? 'Subscribe, pay after trial' : `Choose ${esc(p.name)}`}</button>`
          : '<span class="btn btn-ghost btn-block is-static">Billing not configured</span>'}
    </article>`;
  }).join('');
  const manage = business.rzpSubscriptionId && ['active', 'authenticated', 'past_due'].includes(business.planStatus)
    ? `<form method="post" action="/billing/cancel" class="cancel-form"><input type="hidden" name="_csrf" value="${esc(csrf)}">
         <button class="linkish danger" type="submit" data-confirm="Cancel at the end of this billing cycle?">Cancel subscription</button></form>` : '';
  const content = `${notice(flash)}
    ${!billingReady ? notice({ kind: 'info', text: 'Billing is not configured on this server yet (Razorpay keys are missing). Your trial keeps working.' }) : ''}
    <div class="billing-status"><span>Current status</span>${statusPill(access)}
      ${business.currentPeriodEnd ? `<span class="muted">Renews ${esc(new Date(business.currentPeriodEnd).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' }))}</span>` : ''}</div>
    <section class="plans">${cards}</section>
    <p class="fine">Prices in INR. GST at 18% is added to every invoice. ${access.kind === 'trial' ? `Subscribing during the trial only sets up the mandate; your first charge is when the trial ends.` : ''} Payments are processed by Razorpay; UPI Autopay and cards are supported.</p>
    ${manage}
    <div id="checkout-error" class="notice notice-error" hidden></div>`;
  const scripts = billingReady
    ? `<script src="https://checkout.razorpay.com/v1/checkout.js" defer></script><script src="/static/billing.js" defer data-key="${esc(keyId)}" data-name="${esc(user.name)}" data-email="${esc(user.email)}" id="billing-js"></script>`
    : '';
  return appShell({ title: 'Plan & billing', user, business, csrf, active: 'billing', content, scripts: scripts + '<script src="/static/confirm.js" defer></script>' });
}

export function errorPage({ status, message }) {
  const body = `<main class="error-page"><img src="/static/logo.svg" alt="Mark7" class="error-logo">
    <p class="eyebrow">Error ${esc(status)}</p><h1>${esc(message)}</h1><a class="btn btn-primary" href="/">Go to Mark7</a></main>`;
  return layout({ title: `Error ${status}`, body, bodyClass: 'paper' });
}
