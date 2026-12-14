#!/usr/bin/env bash
# Mark7 stack: first-time setup. Run on the server from the repo root:  ./scripts/setup.sh
set -euo pipefail
cd "$(dirname "$0")/.."

[ -f .env ] || { cp .env.example .env; echo "Created .env. Edit MARK7_DOMAIN, MARK7_ACME_EMAIL and SMTP_*, then run again."; exit 1; }
set -a; . ./.env; set +a
[ "${MARK7_DOMAIN}" != "mark7.example.in" ] || { echo "Set MARK7_DOMAIN in .env first."; exit 1; }

command -v docker >/dev/null || { echo "Install Docker first: https://docs.docker.com/engine/install/"; exit 1; }
rnd() { openssl rand -hex "$1"; }

# ---- secrets are generated once and never overwritten ----
if [ ! -f inbox/inbox.env ]; then
  PG_PW=$(rnd 24); REDIS_PW=$(rnd 24)
  cat > inbox/inbox-db.env <<EOF
POSTGRES_DB=chatwoot_production
POSTGRES_USER=postgres
POSTGRES_PASSWORD=${PG_PW}
EOF
  cat > inbox/inbox.env <<EOF
SECRET_KEY_BASE=$(rnd 64)
ACTIVE_RECORD_ENCRYPTION_PRIMARY_KEY=$(rnd 16)
ACTIVE_RECORD_ENCRYPTION_DETERMINISTIC_KEY=$(rnd 16)
ACTIVE_RECORD_ENCRYPTION_KEY_DERIVATION_SALT=$(rnd 16)
FRONTEND_URL=https://inbox.${MARK7_DOMAIN}
FORCE_SSL=false
ENABLE_ACCOUNT_SIGNUP=false
DEFAULT_LOCALE=en
POSTGRES_HOST=inbox-db
POSTGRES_PORT=5432
POSTGRES_DATABASE=chatwoot_production
POSTGRES_USERNAME=postgres
POSTGRES_PASSWORD=${PG_PW}
REDIS_URL=redis://inbox-redis:6379
REDIS_PASSWORD=${REDIS_PW}
RAILS_ENV=production
RAILS_MAX_THREADS=5
RAILS_LOG_TO_STDOUT=true
LOG_LEVEL=info
ACTIVE_STORAGE_SERVICE=local
MAILER_SENDER_EMAIL=${MAIL_FROM}
SMTP_DOMAIN=${MARK7_DOMAIN}
SMTP_ADDRESS=${SMTP_HOST}
SMTP_PORT=${SMTP_PORT}
SMTP_USERNAME=${SMTP_USERNAME}
SMTP_PASSWORD=${SMTP_PASSWORD}
SMTP_AUTHENTICATION=login
SMTP_ENABLE_STARTTLS_AUTO=true
ENABLE_PUSH_RELAY_SERVER=false
EOF
  echo "Generated inbox secrets."
fi

if [ ! -f flows/flows.env ]; then
  AP_PG_PW=$(rnd 24)
  cat > flows/flows-db.env <<EOF
POSTGRES_DB=activepieces
POSTGRES_USER=postgres
POSTGRES_PASSWORD=${AP_PG_PW}
EOF
  cat > flows/flows.env <<EOF
AP_ENGINE_EXECUTABLE_PATH=dist/packages/engine/main.js
AP_ENVIRONMENT=prod
AP_FRONTEND_URL=https://flows.${MARK7_DOMAIN}
AP_API_KEY=$(rnd 64)
AP_ENCRYPTION_KEY=$(rnd 16)
AP_JWT_SECRET=$(rnd 32)
AP_POSTGRES_HOST=flows-db
AP_POSTGRES_PORT=5432
AP_POSTGRES_DATABASE=activepieces
AP_POSTGRES_USERNAME=postgres
AP_POSTGRES_PASSWORD=${AP_PG_PW}
AP_REDIS_HOST=flows-redis
AP_REDIS_PORT=6379
AP_EXECUTION_MODE=SANDBOX_CODE_ONLY
AP_NETWORK_MODE=STRICT
AP_FLOW_TIMEOUT_SECONDS=600
AP_WEBHOOK_TIMEOUT_SECONDS=30
AP_TRIGGER_DEFAULT_POLL_INTERVAL=5
AP_TELEMETRY_ENABLED=false
AP_SMTP_HOST=${SMTP_HOST}
AP_SMTP_PORT=${SMTP_PORT}
AP_SMTP_USERNAME=${SMTP_USERNAME}
AP_SMTP_PASSWORD=${SMTP_PASSWORD}
AP_SMTP_SENDER_EMAIL=$(echo "${MAIL_FROM}" | sed -E 's/.*<(.*)>.*/\1/')
AP_SMTP_SENDER_NAME=Mark7
EOF
  echo "Generated flows secrets."
fi
chmod 600 inbox/*.env flows/*.env

# ---- build the Mark7-branded Flows image (one time, ~10-20 min, needs ~6 GB RAM free) ----
if ! docker image inspect mark7/flows:0.95.0 >/dev/null 2>&1; then
  ./scripts/build-flows.sh
fi

# ---- databases + Mark7 branding for the inbox ----
docker compose up -d inbox-db inbox-redis flows-db flows-redis
sleep 8
docker compose run --rm inbox bundle exec rails db:chatwoot_prepare
docker compose run --rm -e MARK7_DOMAIN="${MARK7_DOMAIN}" \
  -v "$(pwd)/inbox/mark7_branding.rb:/app/mark7_branding.rb:ro" \
  inbox bundle exec rails runner /app/mark7_branding.rb

docker compose up -d
echo
echo "Mark7 is starting:"
echo "  Inbox : https://inbox.${MARK7_DOMAIN}   (first visit creates the super-admin)"
echo "  Flows : https://flows.${MARK7_DOMAIN}   (first sign-up becomes the platform admin)"
