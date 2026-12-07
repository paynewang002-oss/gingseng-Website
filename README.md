# Changbaishan Ginseng Website

Static storefront plus a Cloudflare Worker backend that reads products from the Shopify Storefront API.

## Deploy

This repository is connected to Cloudflare Workers Builds. Pushing to `main` triggers an automatic build and deploy of the Worker `ginseng-website`.

Manual deploy:

```
npm install
npm run deploy
```

- Build output: `public/`
- Production: https://changbaishanginseng.com

## Config

Runtime variables and secrets live in Cloudflare Worker -> Settings -> Variables and Secrets. The `vars` block in `wrangler.jsonc` only holds non-secret values.

Keep `CHECKOUT_ENABLED` set to `"true"`, otherwise the storefront checkout button is disabled by the front end.

Keep Cloudflare **SSL/TLS → Edge Certificates → Always Use HTTPS** enabled for the domain. It upgrades HTTP page visits before the storefront runs; HTTPS-only checkout origin validation is intentional. The Worker also redirects HTTP requests on its handled routes. Automatic HTTPS Rewrites alone does not upgrade the page URL. See [the HTTP checkout incident](docs/https-origin-rejection-2026-12-07.md).

## Checkout diagnostics

Run `npm test` for local checkout failure regression tests and `npm run build` to regenerate the five-language storefront. Checkout errors show a localized explanation and feedback details; the Worker logs matching failure identifiers without raw customer data or checkout links. See [the error reference](docs/checkout-error-reference.md) for the code mapping and diagnostic limits.

Optional shopping-action counts cover successful cart additions, checkout-link receipt and initiated redirects, subject to the visitor's analytics choice. See [measurement definitions and Cloudflare chart filters](docs/shopping-analytics.md). These are action counts, not unique shoppers or confirmed payments.
