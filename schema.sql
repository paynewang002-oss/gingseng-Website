PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS customers (
  shopify_id TEXT PRIMARY KEY,
  email TEXT,
  email_normalized TEXT,
  marketing_state TEXT NOT NULL DEFAULT 'NOT_SUBSCRIBED',
  updated_at TEXT NOT NULL,
  deleted INTEGER NOT NULL DEFAULT 0 CHECK (deleted IN (0, 1)),
  synced_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS customers_email ON customers(email_normalized);

CREATE TABLE IF NOT EXISTS contacts (
  id TEXT PRIMARY KEY,
  email TEXT NOT NULL,
  email_normalized TEXT NOT NULL,
  name TEXT NOT NULL DEFAULT '',
  message TEXT NOT NULL,
  locale TEXT NOT NULL DEFAULT 'en',
  marketing_consent INTEGER NOT NULL DEFAULT 0 CHECK (marketing_consent IN (0, 1)),
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS contacts_email ON contacts(email_normalized);

CREATE TABLE IF NOT EXISTS subscribers (
  email_normalized TEXT PRIMARY KEY,
  email TEXT NOT NULL,
  locale TEXT NOT NULL DEFAULT 'en',
  state TEXT NOT NULL DEFAULT 'SUBSCRIBED',
  email_verified INTEGER NOT NULL DEFAULT 0 CHECK (email_verified IN (0, 1)),
  subscribed_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS consent_events (
  id TEXT PRIMARY KEY,
  email_normalized TEXT NOT NULL,
  consent INTEGER NOT NULL CHECK (consent IN (0, 1)),
  source TEXT NOT NULL,
  policy_version TEXT NOT NULL,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS consent_events_email ON consent_events(email_normalized);

CREATE TABLE IF NOT EXISTS webhook_events (
  event_id TEXT PRIMARY KEY,
  topic TEXT NOT NULL,
  subject_id TEXT,
  received_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS ratelimits (
  key TEXT PRIMARY KEY,
  requests INTEGER NOT NULL,
  expires_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS ratelimits_expiry ON ratelimits(expires_at);

CREATE TABLE IF NOT EXISTS settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  expires_at INTEGER
);

CREATE TABLE IF NOT EXISTS community_members (
  id TEXT PRIMARY KEY,
  shopify_id TEXT NOT NULL UNIQUE,
  email TEXT,
  shopify_name TEXT NOT NULL DEFAULT '',
  nickname TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  last_login_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS community_sessions (
  token_hash TEXT PRIMARY KEY,
  member_id TEXT NOT NULL REFERENCES community_members(id) ON DELETE CASCADE,
  expires_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS community_sessions_expiry ON community_sessions(expires_at);
CREATE TABLE IF NOT EXISTS community_logins (
  state_hash TEXT PRIMARY KEY,
  return_to TEXT NOT NULL,
  expires_at INTEGER NOT NULL,
  ticket_hash TEXT UNIQUE,
  shopify_id TEXT
);
CREATE TABLE IF NOT EXISTS community_comments (
  id TEXT PRIMARY KEY,
  article_slug TEXT NOT NULL,
  member_id TEXT NOT NULL REFERENCES community_members(id) ON DELETE CASCADE,
  parent_id TEXT REFERENCES community_comments(id) ON DELETE SET NULL,
  body TEXT NOT NULL CHECK (length(body) BETWEEN 1 AND 2000),
  locale TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  status TEXT NOT NULL DEFAULT 'visible' CHECK (status IN ('visible', 'hidden', 'deleted')),
  nonce TEXT NOT NULL,
  UNIQUE(member_id, nonce)
);
CREATE INDEX IF NOT EXISTS community_comments_thread ON community_comments(article_slug, status, created_at DESC, id DESC);
