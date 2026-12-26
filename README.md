# Ingredient Inspector (working title)

A privacy-first browser utility for finding ingredients you want to pay attention to in food, cosmetics and other labelled products.

## Intended workflow

1. Set a personal ingredient watchlist.
2. Scan a retail barcode, photograph an ingredient list, search for a product, or paste ingredient text.
3. See matching terms highlighted in the source ingredient text.

The application is intended to be a static, install-optional progressive web app (PWA). No account, application backend, tracking, advertisements or mandatory installation. Preferences and label-image processing stay on the device. Online product lookup sends the barcode or product search query to the external provider.

**This is a label-reading aid, not an allergy safety guarantee.** Product databases and OCR can be inaccurate or incomplete; always check the current packaging. No match is not proof of absence.

## Status

Phase 1: technical feasibility prototype. No working scanner or deployment exists yet. The project name and software license are pending owner approval.

- [Product specification](docs/product-spec.md)
- [Architecture and feasibility](docs/architecture.md)
- [Threat model and privacy](docs/threat-model.md)
- [Quality gates](docs/quality-gates.md)
- [Roadmap](docs/roadmap.md)

## Local development

Use Node.js 24 and npm.

```sh
npm ci
npm run dev
```

The prototype validates GTIN-8/12/13/14 check digits without contacting a product database. UPC-E decoding/expansion is not implemented. A valid barcode does not identify a product or establish ingredient safety.

```sh
npm run check
npm run typecheck
npm test
npm run build
npm audit --audit-level=high
npx playwright install chromium
npm run test:e2e
```

The browser smoke test checks local manual validation and rejects external requests. The production build is static; no deployment has been configured.
