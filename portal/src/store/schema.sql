-- Mark7 Portal schema. Applied on every start; every statement is idempotent.
CREATE TABLE IF NOT EXISTS businesses (
  id               BIGSERIAL PRIMARY KEY,
  name             TEXT NOT NULL,
  plan             TEXT,                          -- starter | growth | pro (null until chosen)
  plan_status      TEXT NOT NULL DEFAULT 'trialing', -- trialing | created | authenticated | active | past_due | halted | paused | cancelled
  trial_ends_at    TIMESTAMPTZ NOT NULL,
  rzp_subscription_id TEXT UNIQUE,
  current_period_end  TIMESTAMPTZ,
  inbox_account_id BIGINT,
  inbox_user_id    BIGINT,
  inbox_status     TEXT NOT NULL DEFAULT 'pending', -- pending | ready | error | disabled
  inbox_error      TEXT,
  flows_requested_at TIMESTAMPTZ,
  created_at       TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS users (
  id            BIGSERIAL PRIMARY KEY,
  business_id   BIGINT NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
  name          TEXT NOT NULL,
  email         TEXT NOT NULL UNIQUE,             -- stored lower-cased
  password_hash TEXT NOT NULL,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS sessions (
  token_hash TEXT PRIMARY KEY,
  user_id    BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  expires_at TIMESTAMPTZ NOT NULL
);
CREATE INDEX IF NOT EXISTS sessions_user_idx ON sessions(user_id);
CREATE TABLE IF NOT EXISTS password_resets (
  token_hash TEXT PRIMARY KEY,
  user_id    BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  expires_at TIMESTAMPTZ NOT NULL,
  used_at    TIMESTAMPTZ
);
CREATE TABLE IF NOT EXISTS webhook_events (
  id          TEXT PRIMARY KEY,
  received_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS kv (
  k TEXT PRIMARY KEY,
  v TEXT NOT NULL
);
