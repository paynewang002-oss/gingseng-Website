import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { DatabaseSync } from 'node:sqlite';
import { createHmac } from 'node:crypto';
import worker from '../worker.mjs';
import { safeReturnTo } from '../community.mjs';
const origin = 'https://changbaishanginseng.com';
const schema = await readFile(new URL('../schema.sql', import.meta.url), 'utf8');
function fixture(baseOnly = false) {
  const sql = new DatabaseSync(':memory:'); sql.exec(baseOnly ? schema.split('CREATE TABLE IF NOT EXISTS community_members')[0] : schema);
  const db = { prepare(query) {
    let values = [];
    const statement = { bind(...args) { values = args; return statement; },
      async first() { return sql.prepare(query).get(...values) || null; },
      async all() { return { results: sql.prepare(query).all(...values) }; },
      async run() { return sql.prepare(query).run(...values); } };
    return statement;
  }, async batch(statements) {
    sql.exec('BEGIN');
    try { const results = []; for (const statement of statements) results.push(await statement.run()); sql.exec('COMMIT'); return results; }
    catch (error) { sql.exec('ROLLBACK'); throw error; }
  } };
  const env = { DB: db, FORM_RATE_SECRET: 'test-rate-secret', SHOPIFY_CLIENT_SECRET: 'test-app-secret',
    SHOPIFY_CLIENT_ID: 'test-app', SHOPIFY_STORE_DOMAIN: 'test-shop.myshopify.com', SHOPIFY_PUBLIC_STORE_ORIGIN: 'https://test-shop.myshopify.com' };
  const request = (path, options = {}) => worker.fetch(new Request(origin + path, options), env);
  return { sql, db, env, request };
}
function signed(params, secret) {
  const groups = new Map();
  for (const [key, value] of params) groups.set(key, [...(groups.get(key) || []), value]);
  const message = [...groups].map(([key, values]) => `${key}=${values.join(',')}`).sort().join('');
  params.set('signature', createHmac('sha256', secret).update(message).digest('hex')); return params;
}
async function begin(f) {
  const response = await f.request('/api/auth/login?returnTo=' + encodeURIComponent('/zh-hans/knowledge/how-ginseng-is-graded/#discussion'));
  assert.equal(response.status, 303);
  const stateCookie = response.headers.get('set-cookie').split(';')[0];
  const target = new URL(response.headers.get('location'));
  assert.equal(target.pathname, '/customer_authentication/login');
  const state = new URL(target.searchParams.get('return_to'), target).searchParams.get('login_state');
  assert.match(stateCookie, /__Host-ginseng_login=/);
  return { state, stateCookie };
}
async function proxy(f, flow, id = '123') {
  const params = signed(new URLSearchParams({ shop: f.env.SHOPIFY_STORE_DOMAIN, timestamp: String(Math.floor(Date.now()/1000)), logged_in_customer_id: id, login_state: flow.state, path_prefix: '/apps/knowledge-login' }), f.env.SHOPIFY_CLIENT_SECRET);
  const response = await f.request('/api/auth/shopify-proxy?' + params);
  assert.equal(response.status, 200);
  const html = await response.text();
  const target = html.match(/url=(https:[^"]+)/)[1].replaceAll('&amp;', '&');
  return new URL(target).pathname + new URL(target).search;
}
async function signIn(f, id = '123') {
  const flow = await begin(f); const complete = await proxy(f, flow, id);
  const previous = globalThis.fetch;
  globalThis.fetch = async (url, options) => {
    if (String(url).endsWith('/admin/oauth/access_token')) return Response.json({ access_token: 'test-only-admin', expires_in: 3600 });
    const payload = JSON.parse(options.body); assert.equal(payload.variables.id, `gid://shopify/Customer/${id}`);
    return Response.json({ data: { customer: { id: payload.variables.id, firstName: 'Reader', lastName: 'Test', displayName: 'Reader Test', defaultEmailAddress: { emailAddress: `reader-${id}@example.test` } } } });
  };
  try {
    const response = await f.request(complete, { headers: { Cookie: flow.stateCookie } });
    assert.equal(response.status, 303);
    assert.equal(response.headers.get('location'), origin + '/zh-hans/knowledge/how-ginseng-is-graded/#discussion');
    const cookies = response.headers.getSetCookie();
    const session = cookies.find(value => value.startsWith('__Host-ginseng_member='));
    assert.match(session, /HttpOnly; Secure; SameSite=Lax/);
    assert.ok(!f.sql.prepare('SELECT token_hash FROM community_sessions').get().token_hash.includes(session.split('=')[1].split(';')[0]));
    return { cookie: session.split(';')[0], complete, stateCookie: flow.stateCookie };
  } finally { globalThis.fetch = previous; }
}
const post = (cookie, overrides = {}) => ({ method: 'POST', headers: { Origin: origin, 'Content-Type': 'application/json', Cookie: cookie || '' }, body: JSON.stringify({ article: 'how-ginseng-is-graded', body: 'A useful discussion <script>alert(1)</script>', nickname: '参友', nonce: crypto.randomUUID(), ...overrides }) });

test('Shopify login binds a signed customer, one-use browser state and a private local profile', async () => {
  const f = fixture(); const login = await signIn(f);
  const member = f.sql.prepare('SELECT * FROM community_members').get();
  assert.equal(member.shopify_id, 'gid://shopify/Customer/123'); assert.equal(member.email, 'reader-123@example.test');
  assert.equal(member.shopify_name, 'Reader Test'); assert.equal(member.nickname, 'Reader'); assert.ok(member.last_login_at);
  const me = await (await f.request('/api/me', { headers: { Cookie: login.cookie } })).json(); assert.equal(me.user.email, member.email);
  const replay = await f.request(login.complete, { headers: { Cookie: login.stateCookie } }); assert.equal(replay.status, 400);
  assert.equal(f.sql.prepare('SELECT COUNT(*) AS n FROM community_members').get().n, 1);
  f.sql.close();
});

test('forged identities, expired signatures and wrong-browser completion cannot create a session', async () => {
  const f = fixture(); const flow = await begin(f);
  const forged = await f.request('/api/auth/shopify-proxy?' + new URLSearchParams({ shop: f.env.SHOPIFY_STORE_DOMAIN, timestamp: String(Date.now()/1000), logged_in_customer_id: '999', login_state: flow.state, signature: '0'.repeat(64) })); assert.equal(forged.status, 403);
  const stale = signed(new URLSearchParams({ shop: f.env.SHOPIFY_STORE_DOMAIN, timestamp: '100', logged_in_customer_id: '999', login_state: flow.state }), f.env.SHOPIFY_CLIENT_SECRET);
  assert.equal((await f.request('/api/auth/shopify-proxy?' + stale)).status, 403);
  const complete = await proxy(f, flow);
  assert.equal((await f.request(complete)).status, 403);
  assert.equal(f.sql.prepare('SELECT COUNT(*) AS n FROM community_sessions').get().n, 0);
  f.sql.close();
});

test('anonymous and cross-origin posts fail; verified comments persist without publishing emails', async () => {
  const f = fixture(); assert.equal((await f.request('/api/comments', post(''))).status, 401);
  const login = await signIn(f);
  const foreign = post(login.cookie); foreign.headers.Origin = 'https://attacker.example'; assert.equal((await f.request('/api/comments', foreign)).status, 403);
  const options = post(login.cookie); const saved = await f.request('/api/comments', options); assert.equal(saved.status, 201); const id = (await saved.json()).id;
  const duplicate = await f.request('/api/comments', options); assert.equal((await duplicate.json()).id, id);
  assert.equal(f.sql.prepare('SELECT COUNT(*) AS n FROM community_comments').get().n, 1);
  const list = await f.request('/api/comments?article=how-ginseng-is-graded'); const body = await list.text();
  assert.ok(body.includes('<script>alert(1)</script>')); assert.ok(!body.includes('@example.test')); assert.ok(!body.includes('shopify_id')); assert.ok(!body.includes('member_id'));
  assert.equal((await f.request('/api/comments', post(login.cookie, { nickname: 'email@example.test' }))).status, 400);
  assert.equal((await f.request('/api/comments', post(login.cookie, { article: '../../unknown' }))).status, 400);
  f.sql.close();
});

test('comments support replies, enforce ownership, and stop accepting expired or signed-out sessions', async () => {
  const f = fixture(); const first = await signIn(f); const second = await signIn(f, '456');
  const parent = (await (await f.request('/api/comments', post(first.cookie))).json()).id;
  assert.equal((await f.request('/api/comments', post(second.cookie, { parentId: parent, body: 'Reply to your point' }))).status, 201);
  assert.equal((await f.request('/api/comments', post(second.cookie, { parentId: parent, article: 'sugar-in-red-ginseng' }))).status, 400);
  assert.equal((await f.request('/api/comments/' + parent, { method: 'DELETE', headers: { Origin: origin, Cookie: second.cookie } })).status, 404);
  assert.equal((await f.request('/api/comments/' + parent, { method: 'DELETE', headers: { Origin: origin, Cookie: first.cookie } })).status, 200);
  assert.equal((await f.request('/api/auth/logout', { method: 'POST', headers: { Origin: origin, Cookie: first.cookie } })).status, 200);
  assert.equal((await f.request('/api/comments', post(first.cookie))).status, 401);
  f.sql.exec('UPDATE community_sessions SET expires_at = 0'); assert.equal((await f.request('/api/comments', post(second.cookie))).status, 401);
  f.sql.close();
});

test('legacy Blog URLs redirect to the same knowledge article and retain query parameters', async () => {
  for (const locale of ['', 'ja/', 'ko/', 'zh-hans/', 'zh-hant/']) {
    const f = fixture(); const response = await f.request('/' + locale + 'blog/how-ginseng-is-graded/?from=bookmark');
    assert.equal(response.status, 308); assert.equal(response.headers.get('location'), origin + '/' + locale + 'knowledge/how-ginseng-is-graded/?from=bookmark'); f.sql.close();
  }
  for (const path of ['https://attacker.example/', '//attacker.example/', '/\\attacker.example/', '/api/auth/complete', '/account/']) assert.equal(safeReturnTo(path), '/knowledge/');
});

test('first use applies the additive schema to an existing database without deleting customer records', async () => {
  const f = fixture(true);
  f.sql.exec("INSERT INTO customers (shopify_id, updated_at, synced_at) VALUES ('existing-customer', '2026-12-11', '2026-12-11')");
  const response = await f.request('/api/comments?article=knowledge');
  assert.equal(response.status, 200); assert.deepEqual((await response.json()).comments, []);
  assert.equal(f.sql.prepare('SELECT COUNT(*) AS n FROM customers').get().n, 1);
  assert.equal((await f.request('/api/comments?article=knowledge')).status, 200);
  f.sql.close();
});
