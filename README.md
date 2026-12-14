# Mark7 Growth Stack: MVP Deploy Kit (Parts 1 and 2)

This kit is two rebranded open-source products running on one server, with automatic HTTPS:

| Mark7 product | URL | Built on | Licence |
|---|---|---|---|
| **Mark7 Inbox**: WhatsApp, website chat, Instagram, Facebook and email in one team inbox | `https://inbox.<your-domain>` | Chatwoot v4.20.3, Community Edition image | MIT |
| **Mark7 Flows**: no-code automations covering lead routing, follow-ups and integrations | `https://flows.<your-domain>` | Activepieces 0.95.0, Community Edition, rebuilt with Mark7 branding | MIT (outside `ee/` folders) |
| **Mark7 Portal**: business signup, plans and billing, one-click sign-in to the Inbox | `https://app.<your-domain>` | Mark7's own code (`portal/`) | Mark7; deps MIT/ISC/BSD |

## 1. What you need
- **A server:** Ubuntu 22.04/24.04 VPS with **4 vCPU and 8 GB RAM** (DigitalOcean BLR, AWS Mumbai, Hetzner or similar) and 80 GB of disk.
- **A domain** with three DNS **A records** pointing to the server IP: `inbox.<domain>`, `flows.<domain>` and `app.<domain>`.
- **SMTP login** for outgoing mail (Zoho Mail, Amazon SES, Brevo or similar).
- **Docker:** install it with `curl -fsSL https://get.docker.com | sh`.

## 2. Install (about 30 minutes)
```bash
git clone <your-private-repo> /opt/mark7 && cd /opt/mark7   # or unzip this kit there
./scripts/setup.sh            # first run creates .env and stops
nano .env                     # set MARK7_DOMAIN, MARK7_ACME_EMAIL, SMTP_*
./scripts/setup.sh            # generates secrets, builds Mark7 Flows, migrates, brands, starts
```
- Open `https://inbox.<domain>` and create the **super admin** account.
- Open `https://flows.<domain>` and sign up. The **first account becomes the platform admin**.
- The Flows image build takes 10 to 20 minutes and needs about 6 GB of free RAM. On a smaller server, build it once on a bigger machine or in CI, then `docker save` / `docker load` it.

## 3. Connect WhatsApp (Mark7 Inbox)
1. In Meta for Developers, create an app of type **Business** and add the **WhatsApp** product.
2. Add and verify the business phone number, and generate a **permanent System User token**.
3. In Mark7 Inbox, go to **Settings → Inboxes → Add Inbox → WhatsApp → WhatsApp Cloud**. Enter the Phone Number ID, Business Account ID and API key (the token).
4. Copy the **Webhook URL and Verify Token** that the inbox shows into Meta → WhatsApp → Configuration, and subscribe to `messages`.
5. Send a test message from your phone. It should appear in the inbox.

Marketing templates need Meta approval. Meta bills conversation and message fees directly to the business's own Meta account.

## 4. Starter automations to build in Mark7 Flows
1. **New WhatsApp lead → CRM + owner alert:** In Mark7 Inbox, go to Settings → Integrations → Webhooks and point it at a **Flows Webhook trigger**. Then create the contact in Google Sheets or the CRM, and send the owner a Slack or email alert.
2. **No reply in 15 minutes → reassign:** use a Schedule trigger, then the Inbox API (`GET /api/v1/accounts/{id}/conversations?status=open`), then reassign the conversation.
3. **Website form → WhatsApp template:** use a Webhook trigger, then an HTTP call to the WhatsApp Cloud API with an approved template.

## 5. Operating
- **Logs:** `docker compose logs -f inbox flows portal`
- **Restart:** `docker compose restart`
- **Backups:** `./scripts/backup.sh` runs nightly via cron (`30 2 * * *`). It keeps 14 days of backups in `/var/backups/mark7`. Copy them off the server with rclone to S3 or Backblaze.
- **Upgrade the inbox:** bump the `chatwoot/chatwoot:vX.Y.Z-ce` tag, then run `docker compose run --rm inbox bundle exec rails db:chatwoot_prepare` and `docker compose up -d`.
- **Upgrade Flows:** run `./scripts/build-flows.sh <new-tag>`, update the image tag in `docker-compose.yml`, then run `docker compose up -d`. The patch script stops with an error if the upstream code has moved.
- **Re-apply inbox branding** (after an upgrade): `docker compose run --rm -e MARK7_DOMAIN=$MARK7_DOMAIN -v $(pwd)/inbox/mark7_branding.rb:/app/mark7_branding.rb:ro inbox bundle exec rails runner /app/mark7_branding.rb`

## 6. Licence rules (keep these)
- The inbox uses the **`-ce` image**, which does not include Chatwoot's commercial `enterprise/` code.
- Flows runs in **Community Edition** mode, like the official image. Never enable, patch or resell anything under `packages/ee` or `packages/server/api/src/app/ee`.
- Keep `docs/OPEN_SOURCE_NOTICES.md` linked from the Mark7 website footer.
- Do not use the "Chatwoot" or "Activepieces" names or logos in Mark7 marketing.

## 7. Known limits of this Part 1 kit
- **Testing:** the kit was syntax-checked and the branding patch was tested on Activepieces source. A full `docker compose up` has not been run here, because the build sandbox has no Docker. Do the first deploy on a staging subdomain.
- **Mobile apps:** customers using the official Chatwoot mobile apps will see Chatwoot branding. A Mark7-branded mobile app is a later part.
- **Invitation emails:** in Flows, these use relative logo paths, so the logo may not show in some email clients. This is fixed in Part 2.
- **Accounts:** see Part 2 below: the portal signs businesses into the Inbox automatically; Flows still has its own login.

## Free hosting: Oracle Cloud Always Free (Arm)

Every image in this stack ships a `linux/arm64` build, so Mark7 runs on Oracle's Always Free Ampere A1 server (2 OCPU, 12 GB RAM, ₹0).

1. Create an Ubuntu 24.04 instance, shape `VM.Standard.A1.Flex`, 2 OCPU / 12 GB, 100 GB boot volume.
2. In the subnet's Security List, add ingress TCP 80 and 443 from `0.0.0.0/0`.
3. Point `inbox.<domain>`, `flows.<domain>` and `app.<domain>` A records at the instance's public IP.
4. On the server:
   ```bash
   git clone https://github.com/matru777-creator/Mark7.git && cd Mark7
   sudo ./scripts/oracle-prep.sh        # Docker, host firewall 80/443, 4 GB swap
   # log out and back in
   cp .env.example .env && nano .env
   ./scripts/build-flows.sh && ./scripts/setup.sh
   ```

Notes: Oracle blocks outbound port 25, so use an SMTP relay on port 587 (e.g. Brevo free tier). Oracle may reclaim Always Free instances that stay idle (under 20% CPU, network and memory) for 7 days.


---

# Part 2: Mark7 Portal (`app.<domain>`)

The portal is where a business signs up, starts its 14-day trial, pays, and opens its tools.

| Feature | How it works |
|---|---|
| Signup / login | Email + password (bcrypt, cost 11), server-side sessions in Postgres (HttpOnly, Secure, SameSite=Lax `__Host-` cookies, 30 days), signed double-submit CSRF tokens on every POST, login/forgot/signup rate limits, strict CSP. |
| Password reset | One-time link by email (SMTP from `.env`), valid 1 hour, stored only as a SHA-256 hash; resetting signs out every other session. No account enumeration. |
| Mark7 Inbox auto-provisioning | On signup the portal calls the Chatwoot **Platform API** (Community Edition): creates an account named after the business, creates the owner as a user (email pre-confirmed), and makes them account **administrator**. If the Inbox is down, the dashboard shows "Try setup again" and a retry reuses whatever was already created. |
| "Open Inbox" (SSO) | `GET /platform/api/v1/users/:id/login` returns a one-time login link (valid 5 minutes); the portal redirects the user to it. If that fails, it falls back to the normal Inbox sign-in page. |
| Mark7 Flows access | "Request Flows access" records the request and emails `MARK7_ADMIN_EMAIL`. The admin invites the user inside Flows (Platform Admin → Users → Invite). See limits below. |
| Billing | Razorpay Subscriptions. Starter ₹999, Growth ₹2,499, Pro ₹4,999 per month + 18% GST (₹1,178.82 / ₹2,948.82 / ₹5,898.82 charged). Razorpay plans are created automatically on first checkout (GST-inclusive), or set `RAZORPAY_PLAN_*`. Subscribing during the trial only sets up the UPI Autopay/card mandate; the first charge is at trial end (`start_at`). |
| Webhook | `POST https://app.<domain>/webhooks/razorpay`, HMAC-SHA256 signature check on the raw body (`X-Razorpay-Signature`), replay-protected by `X-Razorpay-Event-Id`. Handles `subscription.authenticated/activated/charged/pending/halted/cancelled/completed/paused/resumed/updated`. |
| Gating | Trial or paid: Inbox and Flows buttons work. `pending` (payment retrying): still works, with a warning. Trial over with no plan, `halted`, `cancelled`: buttons switch to "Choose a plan". Optional `PORTAL_ENFORCE_INBOX_BILLING=true` also **suspends** the business's Inbox account through the Platform API when a subscription halts or is cancelled, and reactivates it when it is paid again. |
| No keys? | With `RAZORPAY_KEY_ID`/`SECRET` empty the billing page shows "Billing is not configured" and the trial keeps working. |

**Database choice:** the portal has its own `postgres:16-alpine` container (`portal-db`, about 30-40 MB RAM with `shared_buffers=32MB`). It is kept separate from Chatwoot's database so Inbox upgrades and migrations can never touch login or billing data, and each can be backed up, restored and upgraded on its own. The portal container is capped at 256 MB; both fit easily in the Oracle A1's 12 GB. Both images have `linux/arm64` builds; all portal npm deps are pure JavaScript (no native compile on arm64).

## Set up Part 2
1. Add an **A record** for `app.<domain>` (e.g. `app.tradingwave.in`).
2. In `.env`, set `MARK7_ADMIN_EMAIL` and, when ready, the Razorpay **test** keys (`rzp_test_...`) and a webhook secret of your choice.
3. Run `./scripts/setup.sh` again. It generates `portal/portal.env` (session secret, DB password) once, creates a "Mark7 Portal" **Platform App** inside the Inbox and stores its token, builds the portal image and starts everything.
   - If the token step fails, create it by hand: Inbox super admin console (`https://inbox.<domain>/super_admin`) → Platform Apps → New, then add `CHATWOOT_PLATFORM_TOKEN=<token>` to `portal/portal.env` and run `docker compose up -d portal`.
4. Razorpay Dashboard (Test mode) → Settings → Webhooks → Add: URL `https://app.<domain>/webhooks/razorpay`, the same secret, events `subscription.*`. Also make sure **Subscriptions** is enabled on the Razorpay account.
5. Test: sign up at `https://app.<domain>`, click **Open Inbox** (you land signed in), choose a plan with Razorpay test UPI/card, and watch `docker compose logs -f portal` for the webhook.

Changing Razorpay keys or SMTP later: edit `.env`, then `docker compose up -d portal`.

## Develop and test the portal
```bash
cd portal && npm install
npm test          # 31 tests: auth, CSRF, reset, webhook + checkout signatures, gating, Chatwoot client (mocked HTTP)
npm run dev       # http://localhost:3000 with an in-memory store, no Postgres needed
```

## Part 2 limits (honest list)
- **Flows has no single sign-on in Community Edition.** Activepieces' SSO, embedding and managed-auth features are in its `ee/` code, which Mark7 does not use. So Flows keeps its own login: the admin invites each business owner (a CE feature), and the owner sets a Flows password from the invitation email. Do **not** set `AP_ALLOW_OPEN_SIGN_UP=true` to skip invites: on CE every user lands on the same Flows platform, so the admin can see all businesses' flows. Per-business isolation in Flows needs a later part (e.g. one project per business created by the admin).
- **Inbox SSO links** are one-time and expire after 5 minutes, so "Open Inbox" asks the portal for a fresh link on every click. The mobile apps still use a normal Inbox email/password: owners can set one with "Forgot password" on the Inbox sign-in page.
- An email that already has an Inbox login created **outside** the portal cannot be linked automatically (Chatwoot only lets a platform app manage users it created). The dashboard says so.
- **Trial expiry** is enforced in the portal (buttons lock). The Inbox account itself is suspended only on Razorpay `halted`/`cancelled` events when `PORTAL_ENFORCE_INBOX_BILLING=true`; a trial that simply runs out without subscribing is not suspended in the Inbox yet (needs a small daily job, next part).
- **Plan changes** (upgrade/downgrade) are not built: cancel, then subscribe to the new plan. GST invoices come from Razorpay's own invoices; the portal does not collect a GSTIN yet.
- One portal container (rate limits are in memory). Scale-out needs Redis-backed limits.
- **Not yet run under Docker:** the build sandbox has no Docker daemon. `docker compose config` (Compose v2.32.4) validates the file, the 31 unit/HTTP tests pass on Node 22, and the Postgres store was checked against a real PostgreSQL 17 server. Do the first deploy on staging.
