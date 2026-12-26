# Product lookup: browser-only feasibility and activation

## Findings (2026-12-26)

The current [Product Opener API documentation](https://openfoodfacts.github.io/openfoodfacts-server/api/) recommends v3 for new integrations and documents read-product limits of 15 requests/minute/IP and search limits of 10/minute/IP. It asks for application identification and completion of its API usage form. The [v3 product reference](https://openfoodfacts.github.io/documentation/docs/Product-Opener/v3/products/get-api-v3-product-code/) and [cosmetics tutorial](https://github.com/openfoodfacts/openfoodfacts-server/blob/main/docs/api/tutorials/scanning-cosmetics-pet-food-and-other-products.md) describe the two provider domains and product types.

Limited HTTP probes with an explicit identifying User-Agent and test Origin (not a browser) returned:

- Open Food Facts, public example barcode 3017620422003: HTTP 200, JSON v3 envelope, food type, matching code and ingredients; Access-Control-Allow-Origin: *.
- Open Beauty Facts, tutorial barcode 3560070791460: HTTP 200, JSON v3 envelope, beauty type, matching code and ingredients; Access-Control-Allow-Origin: *.
- The food barcode requested from the beauty endpoint with explicit beauty type: HTTP 404, a structured different-product-type result and the same CORS header.

These results establish basic HTTP feasibility, not reliable browser permission, coverage of Lithuanian products or provider consent. Errors, redirects and rate-limiting responses may differ.

### Browser app identification

The main docs ask for a custom User-Agent. Chromium may discard a programmatically supplied User-Agent (see [MDN](https://developer.mozilla.org/en-US/docs/Glossary/Forbidden_request_header)). The official [Dart SDK HTTP helper](https://github.com/openfoodfacts/openfoodfacts-dart/blob/master/lib/src/utils/http_helper.dart) omits this header on web and adds app identification to request parameters via its [URI helper](https://github.com/openfoodfacts/openfoodfacts-dart/blob/master/lib/src/utils/uri_helper.dart). The [web CORS issue](https://github.com/openfoodfacts/openfoodfacts-dart/issues/1089) illustrates that unsupported headers can block requests. Both live responses also advertised X-User-Agent in their CORS allow-headers, but that alone does not establish that it meets identification requirements.

This adapter follows the SDK-style query-parameter approach (app_name, app_version, app_platform and a public repository contact reference), without a UUID or personal information. Do not treat this as explicit permission: the [browser identification issue](https://github.com/openfoodfacts/openfoodfacts-server/issues/5264) is still unresolved, and the general API documentation asks for the header. Obtain confirmation that this approach is acceptable for both providers; adapt it if maintainers prescribe an alternative.

## Implementation and safety boundaries

- Default production builds make no product requests. The explicit build variable VITE_PRODUCT_LOOKUP_ENABLED=true enables the integration only after approval. No backend, account, API credential, proxy or cookie is used.
- After scanning or entering a validated GTIN, choose a product category and deliberately submit a lookup. By default cosmetics is selected. No automatic fallback between databases or redirects. A different-type result asks the user to switch manually.
- The fixed HTTPS hosts and v3 endpoint receive only the barcode, selected category, minimal requested fields, static app identification and ordinary network metadata. Fetch uses CORS, omitted credentials, no referrer and no persistent HTTP cache. Watchlists and label images/text are never sent. Provider sees the IP and browser metadata.
- Product codes and declared category must match; leading-zero-equivalent GTINs are accepted. Only bounded JSON (256 KiB) and bounded strings are used. Invalid data fails closed. Product text is rendered as text rather than markup.
- The page-wide monotonic budget spaces requests at least six seconds apart across categories, pauses for a minute on rate limits, timeout or opaque network errors, and never retries automatically. Provider IP limits can also be affected by other tabs or shared connections. One in-flight request has a 15-second deadline and aborts on cancel, barcode/category change or view exit.
- Only current product data is held in page memory. Ingredient text variants are deduplicated and inspected separately for default, Lithuanian, Polish and English where present; traces are shown separately when provided. Missing or oversized fields are unavailable, not proof of absence. Record last-modified date is not a formulation or verification date.
- Returned records identify the source, link to the product and credit ODbL. No product images, redistribution, database merging or persistent product cache is included. Review each provider's terms and database-content reuse obligations before enabling. This is a label-reading aid and cannot guarantee allergy safety.

## Activation checklist (not yet completed)

1. Project owner completes the API usage form linked in the official documentation. Explain the no-backend read-only app, expected small family/personal traffic, explicit barcode submission, rate budget and data attribution.
2. Ask the maintainers, via the documented contact route, about both databases: can a browser-only client use the SDK-style query parameters with repository contact URL in lieu of a custom User-Agent? Is X-User-Agent or another identification method preferred? Confirm applicable rate limits and data reuse/attribution. Do not send project-user data in the request.
3. After confirmation, enable the build flag in a test deployment only. Check both HTTPS endpoints from actual Android Chrome, iOS Safari and embedded browser views, including successful lookups, 404, 429/503, offline/error, timeouts and cancellation. Do not intentionally trigger rate limits on live servers; simulate errors locally.
4. Sample a small, consented set of real products from local shops and compare the returned ingredients against current packaging. Record unknown barcodes, wrong variants, missing ingredient text and stale records; no sensitive user profiles or watchlists.
5. Review the provider terms and privacy disclosure, then explicitly enable in the approved production deployment. Keep manual and OCR fallbacks usable on any failure.

Playwright enables lookup only in a separate dist-e2e build, uses mocked responses, and does not send live requests. Product-name search is deliberately deferred: the documented Search-a-licious service is not currently supported on Open Beauty Facts, and search has separate rate limits and requirements.
