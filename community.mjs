import { communitySchema } from './community-schema.mjs';
import { articleSlugs } from './content/article-slugs.mjs';
const ORIGIN = 'https://changbaishanginseng.com';
const SESSION = '__Host-ginseng_member';
const LOGIN = '__Host-ginseng_login';
const encoder = new TextEncoder();
const readyDatabases = new WeakMap();
export async function ensureCommunityDatabase(db) {
  if (!db) return;
  if (!readyDatabases.has(db)) {
    const migration = db.batch(communitySchema.map(sql => db.prepare(sql))).catch(error => { readyDatabases.delete(db); throw error; });
    readyDatabases.set(db, migration);
  }
  await readyDatabases.get(db);
}
const allowedThreads = new Set(['knowledge', ...articleSlugs]);
const tokenPattern = /^[a-f0-9]{64}$/;
const uuidPattern = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;
const now = () => Date.now();
async function hash(value) {
  const data = await crypto.subtle.digest('SHA-256', encoder.encode(value));
  return [...new Uint8Array(data)].map(byte => byte.toString(16).padStart(2, '0')).join('');
}
function randomToken() {
  return [...crypto.getRandomValues(new Uint8Array(32))].map(byte => byte.toString(16).padStart(2, '0')).join('');
}
function cookie(request, name) {
  const values = (request.headers.get('Cookie') || '').split(';').map(part => part.trim()).filter(part => part.startsWith(`${name}=`));
  return values.length === 1 ? values[0].slice(name.length + 1) : '';
}
function setCookie(name, value, seconds) {
  return `${name}=${value}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=${seconds}`;
}
export function safeReturnTo(value) {
  if (typeof value !== 'string' || value.length > 500 || /[\\\u0000-\u0020\u007f]/.test(value)) return '/knowledge/';
  try {
    const url = new URL(value, ORIGIN);
    if (url.origin !== ORIGIN || !/^\/(?:ja\/|ko\/|zh-hans\/|zh-hant\/)?(?:knowledge(?:\/|$)|$)/.test(url.pathname)) return '/knowledge/';
    return url.pathname + url.search + url.hash;
  } catch { return '/knowledge/'; }
}
export async function validProxySignature(params, secret) {
  if (!secret || params.getAll('signature').length !== 1 || !tokenPattern.test(params.get('signature') || '')) return false;
  for (const name of ['shop', 'timestamp', 'logged_in_customer_id', 'login_state']) if (params.getAll(name).length !== 1) return false;
  const grouped = new Map();
  for (const [key, value] of params) if (key !== 'signature') grouped.set(key, [...(grouped.get(key) || []), value]);
  const message = [...grouped].map(([key, values]) => `${key}=${values.join(',')}`).sort().join('');
  const key = await crypto.subtle.importKey('raw', encoder.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['verify']);
  const signature = Uint8Array.from(params.get('signature').match(/../g), byte => parseInt(byte, 16));
  return crypto.subtle.verify('HMAC', key, signature, encoder.encode(message));
}
function redirect(destination, cookies = []) {
  const headers = new Headers({ Location: destination, 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer' });
  for (const value of cookies) headers.append('Set-Cookie', value);
  return new Response(null, { status: 303, headers });
}
function proxyPage(destination) {
  const escaped = destination.replaceAll('&', '&amp;').replaceAll('"', '&quot;').replaceAll('<', '&lt;');
  return new Response(`<!doctype html><html lang="en"><meta charset="utf-8"><meta name="robots" content="noindex"><meta name="referrer" content="no-referrer"><meta http-equiv="refresh" content="0;url=${escaped}"><title>Continue signing in</title><p><a href="${escaped}">Continue to Changbaishan Ginseng</a></p></html>`, {
    headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer' }
  });
}
export async function currentMember(request, env) {
  const token = cookie(request, SESSION);
  if (!tokenPattern.test(token)) return null;
  if (!env.DB) return null;
  return env.DB.prepare(`SELECT m.id, m.shopify_id, m.email, m.shopify_name, m.nickname, m.last_login_at
    FROM community_sessions s JOIN community_members m ON m.id = s.member_id
    WHERE s.token_hash = ? AND s.expires_at > ?`).bind(await hash(token), now()).first();
}
function publicComment(row, member) {
  return { id: row.id, author: row.nickname, body: row.body, parentId: row.parent_id,
    locale: row.locale, createdAt: new Date(row.created_at).toISOString(), canDelete: row.member_id === member?.id };
}

export async function communityRoute(request, env, helpers) {
  const { HttpError, json, requireDatabase, requireSameOrigin, readJson, rateLimit, adminGraphql, textValue, shopDomain } = helpers;
  const url = new URL(request.url); const path = url.pathname.replace(/\/$/, '');
  if (!(path === '/api/me' || path.startsWith('/api/auth/') || path === '/api/comments' || path.startsWith('/api/comments/'))) return null;
  await ensureCommunityDatabase(env.DB);
  const fail = (status, code, message) => { throw new HttpError(status, code, message); };
  const thread = slug => allowedThreads.has(slug) ? slug : fail(400, 'INVALID_ARTICLE', 'Please choose an article.');
  const loggedIn = async () => (await currentMember(request, env)) || fail(401, 'LOGIN_REQUIRED', 'Please sign in to join the discussion.');
  if (path === '/api/me' && request.method === 'GET') {
    const member = await currentMember(request, env);
    return json({ user: member ? { id: member.id, nickname: member.nickname, email: member.email } : null });
  }
  if (path === '/api/auth/login' && request.method === 'GET') {
    if (url.origin !== ORIGIN) return redirect(ORIGIN + url.pathname + url.search);
    const db = requireDatabase(env);
    await rateLimit(request, env, 'member-login', 20);
    const state = randomToken(); const expires = now() + 10 * 60 * 1000;
    const returnTo = safeReturnTo(url.searchParams.get('returnTo'));
    await db.batch([
      db.prepare('DELETE FROM community_logins WHERE expires_at < ?').bind(now()),
      db.prepare('DELETE FROM community_sessions WHERE expires_at < ?').bind(now()),
      db.prepare('INSERT INTO community_logins (state_hash, return_to, expires_at) VALUES (?, ?, ?)').bind(await hash(state), returnTo, expires)
    ]);
    const proxyPath = '/apps/knowledge-login?' + new URLSearchParams({ login_state: state });
    const storeOrigin = env.SHOPIFY_PUBLIC_STORE_ORIGIN || `https://${shopDomain(env)}`;
    const destination = new URL('/customer_authentication/login', storeOrigin);
    destination.searchParams.set('return_to', proxyPath);
    return redirect(destination.href, [setCookie(LOGIN, state, 600)]);
  }
  if (path === '/api/auth/shopify-proxy' && request.method === 'GET') {
    const params = url.searchParams;
    if (params.get('shop') !== shopDomain(env) || !await validProxySignature(params, env.SHOPIFY_CLIENT_SECRET)) fail(403, 'INVALID_LOGIN_SIGNATURE', 'The sign-in link could not be verified.');
    const timestamp = Number(params.get('timestamp')) * 1000;
    if (!Number.isFinite(timestamp) || timestamp < now() - 300000 || timestamp > now() + 30000) fail(403, 'LOGIN_EXPIRED', 'Please start signing in again.');
    const state = params.get('login_state'); const customer = params.get('logged_in_customer_id');
    if (!tokenPattern.test(state || '') || !/^\d{1,25}$/.test(customer || '')) fail(401, 'LOGIN_REQUIRED', 'Shopify did not confirm a signed-in customer. Please return to the website and sign in again.');
    const ticket = randomToken();
    const updated = await requireDatabase(env).prepare(`UPDATE community_logins SET ticket_hash = ?, shopify_id = ?
      WHERE state_hash = ? AND expires_at > ? AND ticket_hash IS NULL RETURNING state_hash`)
      .bind(await hash(ticket), `gid://shopify/Customer/${customer}`, await hash(state), now()).first();
    if (!updated) fail(400, 'LOGIN_EXPIRED', 'Please start signing in again.');
    return proxyPage(ORIGIN + '/api/auth/complete?' + new URLSearchParams({ state, ticket }));
  }
  if (path === '/api/auth/complete' && request.method === 'GET') {
    const state = url.searchParams.get('state'); const ticket = url.searchParams.get('ticket');
    if (!tokenPattern.test(state || '') || !tokenPattern.test(ticket || '') || cookie(request, LOGIN) !== state) fail(403, 'INVALID_LOGIN_STATE', 'Please sign in from this browser again.');
    const db = requireDatabase(env);
    const flow = await db.prepare(`DELETE FROM community_logins WHERE state_hash = ? AND ticket_hash = ? AND expires_at > ? RETURNING shopify_id, return_to`)
      .bind(await hash(state), await hash(ticket), now()).first();
    if (!flow?.shopify_id) fail(400, 'LOGIN_EXPIRED', 'Please start signing in again.');
    const data = await adminGraphql(env, `query CommunityCustomer($id: ID!) {
      customer(id: $id) { id firstName lastName displayName defaultEmailAddress { emailAddress } }
    }`, { id: flow.shopify_id });
    const customer = data.customer;
    if (customer?.id !== flow.shopify_id) fail(401, 'CUSTOMER_UNAVAILABLE', 'This customer account is no longer available.');
    const email = customer.defaultEmailAddress?.emailAddress || null;
    const name = String(customer.displayName || '').slice(0, 200);
    const firstName = String(customer.firstName || '').trim();
    const nickname = firstName && !firstName.includes('@') ? firstName.slice(0, 40) : `Member ${crypto.randomUUID().slice(0, 6)}`;
    await db.prepare(`INSERT INTO community_members (id, shopify_id, email, shopify_name, nickname, created_at, last_login_at)
      VALUES (?, ?, ?, ?, ?, ?, ?) ON CONFLICT(shopify_id) DO UPDATE SET email = excluded.email,
      shopify_name = excluded.shopify_name, last_login_at = excluded.last_login_at`)
      .bind(crypto.randomUUID(), customer.id, email, name, nickname, now(), now()).run();
    const member = await db.prepare('SELECT id FROM community_members WHERE shopify_id = ?').bind(customer.id).first();
    const session = randomToken();
    await db.prepare('INSERT INTO community_sessions (token_hash, member_id, expires_at) VALUES (?, ?, ?)')
      .bind(await hash(session), member.id, now() + 7 * 86400000).run();
    return redirect(ORIGIN + safeReturnTo(flow.return_to), [setCookie(SESSION, session, 7 * 86400), setCookie(LOGIN, '', 0)]);
  }
  if (path === '/api/auth/logout' && request.method === 'POST') {
    requireSameOrigin(request);
    const token = cookie(request, SESSION);
    if (tokenPattern.test(token)) await requireDatabase(env).prepare('DELETE FROM community_sessions WHERE token_hash = ?').bind(await hash(token)).run();
    return json({ ok: true }, 200, { 'Set-Cookie': setCookie(SESSION, '', 0) });
  }
  if (path === '/api/comments' && request.method === 'GET') {
    const slug = thread(url.searchParams.get('article'));
    const member = await currentMember(request, env); const cursor = url.searchParams.get('before');
    let time = Number.MAX_SAFE_INTEGER; let id = 'ffffffff-ffff-ffff-ffff-ffffffffffff';
    if (cursor) {
      const pieces = cursor.split('_'); time = Number(pieces[0]); id = pieces[1];
      if (!Number.isSafeInteger(time) || time <= 0 || !uuidPattern.test(id || '')) fail(400, 'INVALID_CURSOR', 'Please reload the discussion.');
    }
    const result = await requireDatabase(env).prepare(`SELECT c.*, m.nickname FROM community_comments c JOIN community_members m ON m.id = c.member_id
      WHERE c.article_slug = ? AND c.status = 'visible' AND (c.created_at < ? OR (c.created_at = ? AND c.id < ?))
      ORDER BY c.created_at DESC, c.id DESC LIMIT 21`).bind(slug, time, time, id).all();
    const rows = result.results || []; const selected = rows.slice(0, 20); const last = selected.at(-1);
    return json({ comments: selected.map(row => publicComment(row, member)), next: rows.length > 20 ? `${last.created_at}_${last.id}` : null });
  }
  if (path === '/api/comments' && request.method === 'POST') {
    requireSameOrigin(request); const member = await loggedIn(); const body = await readJson(request, 10000);
    const slug = thread(body.article); const message = textValue(body.body, 'message', 2000, true);
    const nickname = textValue(body.nickname, 'nickname', 40, true);
    if (/[\r\n@]/.test(nickname)) fail(400, 'INVALID_NICKNAME', 'Use a nickname without an email address.');
    if (!uuidPattern.test(body.nonce || '')) fail(400, 'INVALID_COMMENT', 'Please try posting again.');
    const parent = body.parentId || null;
    const db = requireDatabase(env);
    const duplicate = await db.prepare('SELECT id FROM community_comments WHERE member_id = ? AND nonce = ?').bind(member.id, body.nonce).first();
    if (duplicate) return json({ ok: true, id: duplicate.id });
    await rateLimit(request, env, `comments-member-${member.id}`, 5);
    await rateLimit(request, env, 'comments-ip', 20);
    if (parent) {
      if (!uuidPattern.test(parent)) fail(400, 'INVALID_REPLY', 'Please choose a comment to reply to.');
      const original = await db.prepare("SELECT id FROM community_comments WHERE id = ? AND article_slug = ? AND status = 'visible'").bind(parent, slug).first();
      if (!original) fail(400, 'INVALID_REPLY', 'This comment is no longer available.');
    }
    const id = crypto.randomUUID(); const locale = ['en', 'ja', 'ko', 'zh-Hans', 'zh-Hant'].includes(body.locale) ? body.locale : 'en';
    await db.batch([
      db.prepare('UPDATE community_members SET nickname = ? WHERE id = ?').bind(nickname, member.id),
      db.prepare(`INSERT INTO community_comments (id, article_slug, member_id, parent_id, body, locale, created_at, nonce)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT(member_id, nonce) DO NOTHING`).bind(id, slug, member.id, parent, message, locale, now(), body.nonce)
    ]);
    const saved = await db.prepare('SELECT id FROM community_comments WHERE member_id = ? AND nonce = ?').bind(member.id, body.nonce).first();
    return json({ ok: true, id: saved.id }, 201);
  }
  const deletion = path.match(/^\/api\/comments\/([a-f0-9-]{36})$/i);
  if (deletion && request.method === 'DELETE') {
    requireSameOrigin(request); const member = await loggedIn();
    const row = await requireDatabase(env).prepare("UPDATE community_comments SET status = 'deleted', body = '[deleted]' WHERE id = ? AND member_id = ? AND status = 'visible' RETURNING id")
      .bind(deletion[1], member.id).first();
    if (!row) fail(404, 'COMMENT_NOT_FOUND', 'The comment was not found.');
    return json({ ok: true });
  }
  return null;
}
