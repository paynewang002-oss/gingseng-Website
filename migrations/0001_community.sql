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
