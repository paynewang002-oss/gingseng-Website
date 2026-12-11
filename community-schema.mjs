// Additive, idempotent migration; uses the existing Worker D1 binding.
export const communitySchema = [
  "CREATE TABLE IF NOT EXISTS community_members (\n  id TEXT PRIMARY KEY,\n  shopify_id TEXT NOT NULL UNIQUE,\n  email TEXT,\n  shopify_name TEXT NOT NULL DEFAULT '',\n  nickname TEXT NOT NULL,\n  created_at INTEGER NOT NULL,\n  last_login_at INTEGER NOT NULL\n)",
  "CREATE TABLE IF NOT EXISTS community_sessions (\n  token_hash TEXT PRIMARY KEY,\n  member_id TEXT NOT NULL REFERENCES community_members(id) ON DELETE CASCADE,\n  expires_at INTEGER NOT NULL\n)",
  "CREATE INDEX IF NOT EXISTS community_sessions_expiry ON community_sessions(expires_at)",
  "CREATE TABLE IF NOT EXISTS community_logins (\n  state_hash TEXT PRIMARY KEY,\n  return_to TEXT NOT NULL,\n  expires_at INTEGER NOT NULL,\n  ticket_hash TEXT UNIQUE,\n  shopify_id TEXT\n)",
  "CREATE TABLE IF NOT EXISTS community_comments (\n  id TEXT PRIMARY KEY,\n  article_slug TEXT NOT NULL,\n  member_id TEXT NOT NULL REFERENCES community_members(id) ON DELETE CASCADE,\n  parent_id TEXT REFERENCES community_comments(id) ON DELETE SET NULL,\n  body TEXT NOT NULL CHECK (length(body) BETWEEN 1 AND 2000),\n  locale TEXT NOT NULL,\n  created_at INTEGER NOT NULL,\n  status TEXT NOT NULL DEFAULT 'visible' CHECK (status IN ('visible', 'hidden', 'deleted')),\n  nonce TEXT NOT NULL,\n  UNIQUE(member_id, nonce)\n)",
  "CREATE INDEX IF NOT EXISTS community_comments_thread ON community_comments(article_slug, status, created_at DESC, id DESC)"
];
