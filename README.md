# Mark7 Growth Stack: MVP Deploy Kit (Part 1)

This kit is two rebranded open-source products running on one server, with automatic HTTPS:

| Mark7 product | URL | Built on | Licence |
|---|---|---|---|
| **Mark7 Inbox**: WhatsApp, website chat, Instagram, Facebook and email in one team inbox | `https://inbox.<your-domain>` | Chatwoot v4.20.3, Community Edition image | MIT |
| **Mark7 Flows**: no-code automations covering lead routing, follow-ups and integrations | `https://flows.<your-domain>` | Activepieces 0.95.0, Community Edition, rebuilt with Mark7 branding | MIT (outside `ee/` folders) |

## 1. What you need
- **A server:** Ubuntu 22.04/24.04 VPS with **4 vCPU and 8 GB RAM** (DigitalOcean BLR, AWS Mumbai, Hetzner or similar) and 80 GB of disk.
- **A domain** with two DNS **A records** pointing to the server IP: `inbox.<domain>` and `flows.<domain>`.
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
- **Logs:** `docker compose logs -f inbox flows`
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
- **Accounts:** the two apps have separate logins for now. A single Mark7 login (SSO) and a customer portal with billing (Razorpay) come in Part 2.

## Free hosting: Oracle Cloud Always Free (Arm)

Every image in this stack ships a `linux/arm64` build, so Mark7 runs on Oracle's Always Free Ampere A1 server (2 OCPU, 12 GB RAM, ₹0).

1. Create an Ubuntu 24.04 instance, shape `VM.Standard.A1.Flex`, 2 OCPU / 12 GB, 100 GB boot volume.
2. In the subnet's Security List, add ingress TCP 80 and 443 from `0.0.0.0/0`.
3. Point `inbox.<domain>` and `flows.<domain>` A records at the instance's public IP.
4. On the server:
   ```bash
   git clone https://github.com/matru777-creator/Mark7.git && cd Mark7
   sudo ./scripts/oracle-prep.sh        # Docker, host firewall 80/443, 4 GB swap
   # log out and back in
   cp .env.example .env && nano .env
   ./scripts/build-flows.sh && ./scripts/setup.sh
   ```

Notes: Oracle blocks outbound port 25, so use an SMTP relay on port 587 (e.g. Brevo free tier). Oracle may reclaim Always Free instances that stay idle (under 20% CPU, network and memory) for 7 days.
