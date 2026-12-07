import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import vm from 'node:vm';
import worker from '../worker.mjs';
import { checkoutUi } from '../content/checkout-ui.mjs';
import { ui } from '../content/ui.mjs';

const source = await readFile(new URL('../public/site.js', import.meta.url), 'utf8');
const sandbox = vm.createContext({ document: { getElementById: () => null }, navigator: { onLine: true },
  AbortController, URL, setTimeout, clearTimeout, Date, fetch: () => { throw new Error('Unexpected real request'); } });
vm.runInContext(source, sandbox);
const { ginsengRequestCheckout, ginsengCheckoutFeedback, GinsengCheckoutError, ginsengCheckoutCategories } = vm.runInContext(
  '({ ginsengRequestCheckout, ginsengCheckoutFeedback, GinsengCheckoutError, ginsengCheckoutCategories })', sandbox);

const origin = 'https://changbaishanginseng.com';
const variantId = 'gid://shopify/ProductVariant/123';
const checkoutUrl = 'https://shop.changbaishanginseng.com/checkouts/test-only';
const payload = { lines: [{ variantId, quantity: 2 }], currency: 'USD', locale: 'en' };
const json = (data, status = 200, headers = {}) => new Response(JSON.stringify(data), { status,
  headers: { 'Content-Type': 'application/json', ...headers } });

test('browser keeps backend error codes and feedback identifiers, without rendering raw messages', async () => {
  const fetcher = async () => json({ error: 'RATE_LIMITED', requestId: 'request-123', message: '<private upstream text>' }, 429,
    { 'CF-Ray': 'ray-456-SIN' });
  await assert.rejects(ginsengRequestCheckout(payload, { fetcher }), error => {
    assert.equal(error.code, 'RATE_LIMITED');
    const feedback = ginsengCheckoutFeedback(error, checkoutUi['zh-Hans']);
    assert.match(feedback, /结账尝试过于频繁/);
    assert.match(feedback, /CK-RATE_LIMITED.*HTTP 429.*ID request-123.*Ray ray-456-SIN/);
    assert.doesNotMatch(feedback, /private upstream/);
    return true;
  });
});

test('browser recognizes edge HTML errors, challenges and malformed successful responses', async () => {
  for (const [response, expected] of [
    [new Response('<h1>Access denied</h1>', { status: 403 }), 'REQUEST_BLOCKED'],
    [new Response('<h1>Check your browser</h1>', { status: 503, headers: { 'cf-mitigated': 'challenge' } }), 'EDGE_CHALLENGE'],
    [new Response('Unavailable', { status: 503 }), 'HTTP_ERROR'],
    [new Response('<html>Unexpected page</html>'), 'INVALID_RESPONSE'],
    [json({ error: 'UNTRUSTED_CUSTOM_CODE' }, 500), 'HTTP_ERROR'],
    [json({ checkoutUrl: 'javascript:alert(1)' }), 'CHECKOUT_URL_INVALID'],
    [json({ checkoutUrl: 'https://user:password@example.com/' }), 'CHECKOUT_URL_INVALID']
  ]) await assert.rejects(ginsengRequestCheckout(payload, { fetcher: async () => response }), error => error.code === expected);
});

test('browser distinguishes connection failure, offline and request timeout, and never retries cart creation', async () => {
  let attempts = 0;
  const fetcher = async () => { attempts++; throw new TypeError('Network failure'); };
  await assert.rejects(ginsengRequestCheckout(payload, { fetcher }), error => error.code === 'NETWORK_ERROR');
  assert.equal(attempts, 1);
  sandbox.navigator.onLine = false;
  try {
    await assert.rejects(ginsengRequestCheckout(payload, { fetcher }), error => error.code === 'OFFLINE');
  } finally { sandbox.navigator.onLine = true; }
  await assert.rejects(ginsengRequestCheckout(payload, { timeoutMs: 5, fetcher: async (_url, options) => new Promise((_resolve, reject) => {
    options.signal.addEventListener('abort', () => reject(new DOMException('Aborted', 'AbortError')), { once: true });
  }) }), error => error.code === 'CLIENT_TIMEOUT');
});

test('browser successful checkout keeps the link and request body intact', async () => {
  const result = await ginsengRequestCheckout(payload, { fetcher: async (url, options) => {
    assert.equal(url, '/api/checkout');
    assert.deepEqual(JSON.parse(options.body), payload);
    return json({ checkoutUrl });
  } });
  assert.equal(result.url, checkoutUrl);
});

test('browser identifies a connection interrupted while reading the response body', async () => {
  await assert.rejects(ginsengRequestCheckout(payload, { fetcher: async () => ({ status: 200, ok: true,
    headers: new Headers({ 'CF-Ray': 'body-interrupted-SIN' }), async json() { throw new TypeError('stream interrupted'); }
  }) }), error => error.code === 'NETWORK_ERROR' && error.rayId === 'body-interrupted-SIN');
});

test('all five languages cover every failure category and use device-neutral guidance', () => {
  assert.equal(Object.keys(checkoutUi).length, 5);
  for (const copy of Object.values(checkoutUi)) {
    for (const category of new Set(Object.values(ginsengCheckoutCategories))) assert.ok(copy.checkoutErrors[category], category);
    assert.doesNotMatch(JSON.stringify(copy), /Safari|Chrome/i);
    assert.match(copy.checkoutHelp, /service@changbaishanginseng\.com/);
  }
  const feedback = ginsengCheckoutFeedback(new Error('private exception'), checkoutUi['zh-Hans']);
  assert.match(feedback, /CK-CHECKOUT_FAILED/);
  assert.doesNotMatch(feedback, /private exception/);
  assert.equal(new GinsengCheckoutError('constructor').code, 'CHECKOUT_FAILED');
});

function environment(requests = 1) {
  return { CHECKOUT_ENABLED: 'true', SHOPIFY_STORE_DOMAIN: 'test.myshopify.com',
    SHOPIFY_STOREFRONT_TOKEN: 'token-not-for-logs', FORM_RATE_SECRET: 'secret-not-for-logs',
    DB: { prepare: () => ({ bind() { return this; }, async first() { return { requests }; } }) } };
}

function checkoutRequest(body = payload, headers = {}) {
  return new Request(`${origin}/api/checkout`, { method: 'POST',
    headers: { Origin: origin, 'Content-Type': 'application/json', 'CF-Connecting-IP': '198.51.100.1', 'CF-Ray': 'test-ray-SIN', ...headers },
    body: JSON.stringify(body) });
}

function successfulCart(overrides = {}) {
  return { data: { cartCreate: { cart: { checkoutUrl, lines: { nodes: [{ quantity: 2, merchandise: { id: variantId } }] } }, userErrors: [], ...overrides } } };
}

async function failingWorker(t, fetcher, expected, status = 502, env = environment(), request = checkoutRequest()) {
  const logs = [];
  t.mock.method(globalThis, 'fetch', fetcher);
  t.mock.method(console, 'error', value => logs.push(JSON.parse(value)));
  const response = await worker.fetch(request, env);
  assert.equal(response.status, status);
  const result = await response.json();
  assert.equal(result.error, expected);
  assert.match(result.requestId, /^[\da-f-]{36}$/);
  assert.equal(response.headers.get('X-Request-ID'), result.requestId);
  assert.equal(logs.length, 1);
  assert.equal(logs[0].requestId, result.requestId);
  assert.equal(logs[0].code, expected);
  assert.doesNotMatch(JSON.stringify({ logs, result }), /token-not-for-logs|secret-not-for-logs|198\.51\.100\.1|private@example\.com|private upstream|test-only/);
  return { response, result, log: logs[0] };
}

test('worker separates Shopify HTTP failures and preserves only safe upstream identifiers', async t => {
  for (const [upstreamStatus, code, status] of [[430, 'SHOP_REQUEST_BLOCKED', 502], [403, 'SHOP_REQUEST_BLOCKED', 502],
    [401, 'SHOP_AUTH_ERROR', 502], [429, 'SHOP_RATE_LIMITED', 429], [503, 'SHOP_UNAVAILABLE', 502]]) {
    await t.test(String(upstreamStatus), async t => {
      const { log } = await failingWorker(t, async () => new Response('private upstream', { status: upstreamStatus,
        headers: { 'X-Request-ID': 'shopify-request-123' } }), code, status);
      assert.equal(log.upstreamStatus, upstreamStatus);
      assert.equal(log.upstreamRequestId, 'shopify-request-123');
    });
  }
});

test('worker separates Shopify GraphQL throttling, auth and other failures even with HTTP 200', async t => {
  for (const [upstreamCode, code, status] of [['THROTTLED', 'SHOP_RATE_LIMITED', 429], ['ACCESS_DENIED', 'SHOP_AUTH_ERROR', 502],
    ['SHOP_INACTIVE', 'SHOP_INACTIVE', 502], ['INTERNAL_SERVER_ERROR', 'SHOP_UNAVAILABLE', 502]]) {
    await t.test(upstreamCode, async t => {
      const { log } = await failingWorker(t, async () => json({ errors: [{ message: 'private upstream', extensions: { code: upstreamCode } }] }), code, status);
      assert.deepEqual(log.graphqlCodes, [upstreamCode]);
    });
  }
});

test('worker separates Shopify timeout, connection failure and malformed body', async t => {
  await t.test('timeout', async t => failingWorker(t, async () => { throw new DOMException('timeout', 'TimeoutError'); }, 'SHOP_TIMEOUT', 504));
  await t.test('network', async t => failingWorker(t, async () => { throw new TypeError('private upstream'); }, 'SHOP_CONNECTION_FAILED'));
  await t.test('body', async t => failingWorker(t, async () => new Response('not JSON'), 'SHOP_RESPONSE_INVALID'));
  await t.test('missing data', async t => failingWorker(t, async () => json({}), 'SHOP_RESPONSE_INVALID'));
});

test('worker reports cart validation and invalid checkout links', async t => {
  await t.test('cart rejected', async t => {
    const { log } = await failingWorker(t, async () => json(successfulCart({ cart: null,
      userErrors: [{ code: 'INVALID', message: 'private upstream' }] })), 'CART_UNAVAILABLE', 409);
    assert.deepEqual(log.cartErrorCodes, ['INVALID']);
  });
  await t.test('cart changed', async t => failingWorker(t, async () => json(successfulCart({ cart: {
    checkoutUrl, lines: { nodes: [{ quantity: 1, merchandise: { id: variantId } }] }
  } })), 'CART_CHANGED', 409));
  await t.test('missing lines', async t => failingWorker(t, async () => json(successfulCart({ cart: { checkoutUrl } })), 'SHOP_RESPONSE_INVALID'));
  await t.test('bad URL', async t => failingWorker(t, async () => json(successfulCart({ cart: {
    checkoutUrl: 'javascript:bad', lines: { nodes: [{ quantity: 2, merchandise: { id: variantId } }] }
  } })), 'CHECKOUT_URL_INVALID'));
});

test('worker identifies local validation, rate limit and database failure before calling Shopify', async t => {
  const noFetch = async () => assert.fail('Shopify must not be called');
  await t.test('origin', async t => failingWorker(t, noFetch, 'ORIGIN_REJECTED', 403, environment(), checkoutRequest(payload, { Origin: 'null' })));
  await t.test('invalid cart', async t => failingWorker(t, noFetch, 'INVALID_CART', 400, environment(), checkoutRequest({ ...payload, lines: [] })));
  await t.test('disabled', async t => failingWorker(t, noFetch, 'CHECKOUT_NOT_READY', 409, { ...environment(), CHECKOUT_ENABLED: 'false' }));
  await t.test('rate', async t => {
    const { response } = await failingWorker(t, noFetch, 'RATE_LIMITED', 429, environment(31));
    assert.equal(response.headers.get('Retry-After'), '600');
  });
  await t.test('database', async t => failingWorker(t, noFetch, 'CHECKOUT_STORAGE_ERROR', 503,
    { ...environment(), DB: { prepare() { throw new Error('private@example.com'); } } }));
});

test('worker successful checkout remains compatible and does not log checkout URLs', async t => {
  t.mock.method(globalThis, 'fetch', async () => json(successfulCart()));
  const log = t.mock.method(console, 'error', () => assert.fail('Success should not emit failure logs'));
  const response = await worker.fetch(checkoutRequest(), environment());
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { checkoutUrl });
  assert.equal(log.mock.callCount(), 0);
});

test('HTTP storefront and API requests upgrade to the same HTTPS host before any side effects', async t => {
  t.mock.method(globalThis, 'fetch', async () => assert.fail('Redirect must happen before Shopify'));
  const env = { DB: { prepare() { assert.fail('Redirect must happen before database access'); } },
    ASSETS: { fetch() { assert.fail('Redirect must happen before serving HTTP assets'); } } };
  for (const host of ['changbaishanginseng.com', 'www.changbaishanginseng.com']) {
    for (const path of ['/', '/products/white-ginseng-slices-6970044560409/?utm_source=friend', '/zh-hans/cart/']) {
      const response = await worker.fetch(new Request(`http://${host}${path}`), env);
      assert.equal(response.status, 308);
      assert.equal(response.headers.get('Location'), `https://${host}${path}`);
    }
    const response = await worker.fetch(new Request(`http://${host}/api/checkout`, { method: 'POST',
      headers: { Origin: `http://${host}`, 'Content-Type': 'application/json' }, body: JSON.stringify(payload) }), env);
    assert.equal(response.status, 308);
    assert.equal(response.headers.get('Location'), `https://${host}/api/checkout`);
  }
});

test('HTTPS checkout still rejects HTTP, opaque, absent and unrelated origins', async t => {
  const cases = [
    ['http://changbaishanginseng.com', 'insecure-site'],
    ['http://www.changbaishanginseng.com', 'insecure-site'],
    ['https://changbaishanginseng.com.attacker.example', 'untrusted'],
    ['null', 'opaque'], [null, 'missing']
  ];
  for (const [sourceOrigin, kind] of cases) await t.test(kind + String(sourceOrigin), async t => {
    const request = checkoutRequest();
    if (sourceOrigin === null) request.headers.delete('Origin');
    else request.headers.set('Origin', sourceOrigin);
    const { log } = await failingWorker(t, async () => assert.fail('Untrusted origin must not reach Shopify'),
      'ORIGIN_REJECTED', 403, environment(), request);
    assert.equal(log.sourceOriginKind, kind);
    assert.equal(log.requestScheme, 'https');
    assert.equal('origin' in log, false);
  });
});

test('HTTPS checkout works for both official hosts and local HTTP development remains usable', async t => {
  t.mock.method(globalThis, 'fetch', async () => json(successfulCart()));
  for (const base of ['https://changbaishanginseng.com', 'https://www.changbaishanginseng.com', 'http://localhost:8787']) {
    const request = new Request(`${base}/api/checkout`, { method: 'POST', headers: { Origin: base, 'Content-Type': 'application/json' },
      body: JSON.stringify(payload) });
    const response = await worker.fetch(request, environment());
    assert.equal(response.status, 200, base);
    assert.deepEqual(await response.json(), { checkoutUrl });
  }
});

async function storefrontSession(checkoutResponse, navigate = () => {}, options = {}) {
  const status = { textContent: '', dataset: {} };
  const handlers = {};
  const button = { disabled: true, parentElement: { querySelector: () => status },
    addEventListener: (name, callback) => { handlers[name] = callback; } };
  const product = { key: 'white', handle: 'test-product', title: 'Test product', images: [{ url: '/image.jpg' }],
    variants: [{ id: variantId, title: '100g', price: 60, available: true, options: [] }] };
  const page = { locale: 'zh-Hans', ui: ui['zh-Hans'], retail: {}, catalog: [product], basePath: '/' };
  const cart = [{ handle: product.handle, variantId, quantity: 2, signature: '100g', price: 60 }];
  let requests = 0;
  const events = [];
  const productPrice = { dataset: {} };
  const addButton = {};
  const form = { dataset: { addProduct: product.handle }, elements: { variant: { value: '0' }, quantity: { value: '1' } },
    querySelector: selector => selector === '.form-status' ? status : selector === 'button[type=submit]' ? addButton : null,
    addEventListener: (name, callback) => { handlers[`form-${name}`] = callback; } };
  const context = vm.createContext({
    document: { getElementById: id => id === 'page-data' ? { textContent: JSON.stringify(page) } : id === 'cart-dialog' ? { showModal() {} } : null,
      querySelectorAll: selector => selector === '[data-checkout]' ? [button] : [],
      querySelector: selector => selector === '[data-add-product]' ? form : selector === '[data-product-price]' ? productPrice : null,
      addEventListener() {}, cookie: '' },
    window: { location: { assign: navigate }, addEventListener() {}, dispatchEvent() {} },
    navigator: { onLine: true }, CustomEvent: class {},
    localStorage: { getItem: key => key === 'ginseng-cart' ? JSON.stringify(cart)
      : key === 'ginseng-privacy' && options.consent ? JSON.stringify(options.consent) : null, setItem() {} },
    AbortController, URL, setTimeout, clearTimeout, Date,
    fetch: async (url, init) => {
      if (url === '/api/config') return json({ checkoutEnabled: true });
      if (url.startsWith('/api/products')) return json({ products: [product], checkoutEnabled: true });
      if (url.startsWith('/api/events/')) {
        events.push({ url, ...init });
        return options.sendEvent ? options.sendEvent() : new Response(null, { status: 204 });
      }
      requests++;
      return checkoutResponse();
    }
  });
  vm.runInContext(source, context);
  await new Promise(setImmediate);
  assert.equal(button.disabled, false, 'Initialisation should enable checkout');
  return { button, status, form, events, add: () => handlers['form-submit']({ preventDefault() {}, currentTarget: form }),
    click: () => handlers.click(), requestCount: () => requests };
}

test('real checkout button renders the classified server error and becomes usable again', async () => {
  const session = await storefrontSession(() => json({ error: 'SHOP_TIMEOUT', requestId: 'server-request-123' }, 504));
  await session.click();
  assert.match(session.status.textContent, /等待结账服务响应超时/);
  assert.match(session.status.textContent, /CK-SHOP_TIMEOUT.*HTTP 504.*ID server-request-123/);
  assert.equal(session.status.dataset.error, 'true');
  assert.equal(session.button.disabled, false);
  assert.equal(session.requestCount(), 1);
});

test('real checkout button distinguishes a thrown redirect error from a request error', async () => {
  const session = await storefrontSession(() => json({ checkoutUrl }), () => { throw new Error('Navigation denied'); });
  await session.click();
  assert.match(session.status.textContent, /已取得结账链接/);
  assert.match(session.status.textContent, /CK-REDIRECT_FAILED/);
  assert.equal(session.button.disabled, false);
});

test('real checkout button navigates to the returned link on success', async () => {
  let destination;
  const session = await storefrontSession(() => json({ checkoutUrl }), url => { destination = url; });
  await session.click();
  assert.equal(destination, checkoutUrl);
  assert.equal(session.requestCount(), 1);
  assert.equal(session.status.dataset.error, 'false');
});

test('shopping analytics requires explicit consent and reports only successful actions', async () => {
  for (const consent of [undefined, { analytics: false, marketing: true }]) {
    const session = await storefrontSession(() => json({ checkoutUrl }), undefined, { consent });
    session.add();
    await session.click();
    assert.equal(session.events.length, 0);
  }
  const options = { consent: { analytics: true, marketing: false } };
  const session = await storefrontSession(() => json({ checkoutUrl }), undefined, options);
  session.form.elements.quantity.value = '0';
  session.add();
  assert.equal(session.events.length, 0);
  session.form.elements.quantity.value = '1';
  session.add();
  await session.click();
  assert.deepEqual(session.events.map(e => e.url), ['/api/events/add-to-cart', '/api/events/checkout-link-ready', '/api/events/checkout-redirect']);
  for (const event of session.events) {
    assert.deepEqual(JSON.parse(event.body), { analyticsConsent: true, version: 1, locale: 'zh-Hans' });
    assert.equal(event.keepalive, true);
    assert.equal(event.credentials, 'omit');
    assert.equal(event.referrerPolicy, 'no-referrer');
  }
  const rejected = await storefrontSession(() => json({ error: 'SHOP_TIMEOUT' }, 504), undefined, options);
  await rejected.click();
  assert.equal(rejected.events.length, 0);
  const redirectFailed = await storefrontSession(() => json({ checkoutUrl }), () => { throw Error('blocked'); }, options);
  await redirectFailed.click();
  assert.deepEqual(redirectFailed.events.map(e => e.url), ['/api/events/checkout-link-ready']);
});

test('failed or hanging optional telemetry never delays checkout navigation', async () => {
  for (const sendEvent of [() => Promise.reject(Error('blocked')), () => new Promise(() => {})]) {
    let destination;
    const session = await storefrontSession(() => json({ checkoutUrl }), url => { destination = url; },
      { consent: { analytics: true, marketing: false }, sendEvent });
    await session.click();
    assert.equal(destination, checkoutUrl);
    assert.equal(session.status.dataset.error, 'false');
  }
});

test('event endpoint accepts only same-origin, consented, bounded events and logs no customer data', async t => {
  const logs = [];
  t.mock.method(console, 'info', value => logs.push(JSON.parse(value)));
  const body = { analyticsConsent: true, version: 1, locale: 'zh-Hans' };
  const request = (value = body, action = 'add-to-cart', headers = {}) => new Request(`${origin}/api/events/${action}`,
    { method: 'POST', headers: { Origin: origin, 'Content-Type': 'application/json', ...headers }, body: JSON.stringify(value) });
  for (const action of ['add-to-cart', 'checkout-link-ready', 'checkout-redirect']) {
    const response = await worker.fetch(request(body, action), environment());
    assert.equal(response.status, 204);
    assert.equal(response.headers.get('Cache-Control'), 'no-store');
  }
  assert.deepEqual(logs, ['add-to-cart', 'checkout-link-ready', 'checkout-redirect'].map(action =>
    ({ event: 'shopping_event', action, locale: 'zh-Hans', version: 1 })));
  for (const [req, env, status] of [
    [request({ ...body, analyticsConsent: false }), environment(), 400],
    [request({ ...body, email: 'private@example.com' }), environment(), 400],
    [request({ ...body, locale: 'ar' }), environment(), 400],
    [request(body, 'purchase'), environment(), 404],
    [request(body, 'add-to-cart', { Origin: 'https://other.example' }), environment(), 403],
    [request(body), environment(121), 429],
    [request({ ...body, unexpected: 'x'.repeat(300) }), environment(), 413]
  ]) assert.equal((await worker.fetch(req, env)).status, status);
  assert.equal(logs.length, 3, 'Rejected events must never be logged as accepted');
});
