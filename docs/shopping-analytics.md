# Shopping action counts

Added 2026-12-07. This headless storefront manages its own browser cart, so Shopify's hosted-store cart analytics must not be assumed to cover it.

## Events

| Accepted POST path (204 only) | Trigger | Meaning |
| --- | --- | --- |
| `/api/events/add-to-cart` | Valid product added and in-memory cart quantity increased | Successful add action; not quantity, unique shoppers or a durable-storage guarantee |
| `/api/events/checkout-link-ready` | `/api/checkout` returns a validated checkout URL | Browser received a usable link; not checkout page load |
| `/api/events/checkout-redirect` | `location.assign` returned without throwing | Redirect initiated; not arrival or payment |

Only browsers with the existing optional analytics preference explicitly enabled send these events. Defaults remain essential-only. The minimal JSON body is `{ analyticsConsent: true, version: 1, locale }`. Requests omit credentials and referrer; no event visitor/session identifier, cart, email or checkout URL is sent. Cloudflare necessarily processes network metadata as the request provider; existing D1 rate limiting uses a secret-derived IP hash for a 10-minute window. Do not describe this as zero personal-data processing.

The endpoint validates the event whitelist, exact body fields, language, origin, payload size and rate limit (120 accepted attempts per IP window across these events). It writes one structured `shopping_event` info log per accepted request. It does not add an analytics database or change payment settings. Analytics failures are ignored by the storefront and never retried or awaited.

## Cloudflare charts

For each action use **HTTP Requests → Requests total**, filtered to exact URI path, method POST and edge response status 204, on this zone. This measures accepted event requests. Edge challenges and rejected payloads do not count. HTTP adaptive analytics can sample/estimate counts: use the accepted structured Workers logs to investigate individual recent reports, within that product's retention. Dashboard time selection does not extend source retention.

These are best-effort action counts from consenting browsers, including our tests. Browser/network blocking and navigation can cause loss. They do not establish a verified human identity and can be forged by a client. No unique-visitor count, person-level funnel, conversion rate or attribution is inferred. Do not divide by all-site RUM visits: those have a different population/collection rule. There is no backfill before launch. Shopify checkout and order records are required to verify arrival, payment and revenue.

## Existing browser and SEO views

RUM browser visits/PV are closer to browsing activity than all HTTP requests, which include assets and bots. Visits are external/direct entries according to Cloudflare's referrer rule, not unique people. Each RUM query is restricted to this site's tag `9f764d5b8e6e402fb0bd1778bc7e2975`. Search referrer/page views are traffic clues, not Search Console clicks, impressions, CTR, rankings or proven organic attribution. Direct/blank referrer can mean unknown source, not necessarily someone typing the URL.

Run `npm test` and `npm run build` before pushing. Tests cover consent, invalid actions, checkout errors, redirect failures, event payloads, endpoint rejection and nonblocking telemetry.
