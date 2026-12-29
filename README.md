# Ingredient Inspector (working title)

A privacy-first browser utility for finding ingredients you want to pay attention to in food, cosmetics and other labelled products.

## Intended workflow

1. Set a personal ingredient watchlist.
2. Scan a retail barcode, photograph an ingredient list, search for a product, or paste ingredient text.
3. See matching terms highlighted in the source ingredient text.

The application is intended to be a static, install-optional progressive web app (PWA). No account, application backend, tracking, advertisements or mandatory installation. Preferences and label-image processing stay on the device. Online product lookup sends the barcode or product search query to the external provider.

**This is a label-reading aid, not an allergy safety guarantee.** Product databases and OCR can be inaccurate or incomplete; always check the current packaging. No match is not proof of absence.

## Status

Phase 1: technical feasibility prototype. Live camera barcode, on-device OCR and local ingredient watchlist experiments exist; a gated online product lookup adapter and install-optional PWA are implemented; real-device validation and deployment are pending. The project name and software license are pending owner approval.

- [Product specification](docs/product-spec.md)
- [Architecture and feasibility](docs/architecture.md)
- [Threat model and privacy](docs/threat-model.md)
- [Quality gates](docs/quality-gates.md)
- [Roadmap](docs/roadmap.md)
- [Camera experiment and manual test plan](docs/scanner-experiment.md)
- [OCR experiment and manual test plan](docs/ocr-experiment.md)
- [Watchlist and matching](docs/watchlist.md)
- [In-app browser compatibility and device test plan](docs/browser-compatibility.md)
- [Installation, offline operation and update policy](docs/pwa.md)
- [Cloudflare Workers Static Assets deployment and setup](docs/deployment.md)
- [Product lookup feasibility, API compliance and activation checklist](docs/product-lookup.md)

## Interface languages

Choose English, Lietuvių or Polski on the home screen. The website and Android app start with the device language when supported and remember your choice separately. Changing the interface leaves ingredient names and scanned text untranslated. On the web, choose the label language separately for Tesseract.

Web messages live in [src/i18n](src/i18n). Keep placeholders such as `{0}` in both translations. Android uses [native string resources](experiments/android-ocr/app/src/main/res) in `values`, `values-lt` and `values-pl`. Technical benchmark output and external error details can remain in English.

## Where to make changes

The web app starts in [src/main.tsx](src/main.tsx). It owns navigation and the in-memory draft shared across screens.

| Directory                                          | Responsibility                                                                   |
| -------------------------------------------------- | -------------------------------------------------------------------------------- |
| [src/barcode](src/barcode)                         | Camera lifecycle, decoding worker, GTIN validation and barcode handoff           |
| [src/labels](src/labels)                           | Photo preparation, cropping, OCR workers and the editor shared with manual entry |
| [src/watchlist](src/watchlist)                     | Browser storage, term validation, matching and highlighted evidence              |
| [src/lookup](src/lookup)                           | Optional product providers and the user-initiated lookup screen                  |
| [src/platform](src/platform)                       | Browser capabilities, offline installation and release updates                   |
| [scripts](scripts)                                 | Build-time asset preparation, service worker and local preview                   |
| [tests](tests) and [e2e](e2e)                      | Unit tests and Playwright browser flows                                          |
| [experiments/android-ocr](experiments/android-ocr) | Native Android app and its own tests, storage and build tooling                  |

The web and Android apps keep separate watchlists. When changing matching rules, check both implementations against the same examples. For labels over 32,000 characters, ask the user to check smaller sections before displaying results.

## Local development

Use Node.js 24 and npm.

```sh
npm ci
npm run dev
```

The prototype validates GTIN-8/12/13/14 check digits and reads EAN-13, EAN-8 and UPC-A using the live camera or a local photo. Live scanning alternates full frames and centre regions after missed detections, requests a higher-resolution rear camera and uses autofocus or a flashlight when the device exposes those controls. The ZXing WASM decoder runs in a worker and is served from the application origin on demand. On supporting browsers the worker also attempts the browser-native barcode detector. Equal GTINs are deduplicated and different candidate values from a photo require explicit review. Camera selection, refocus and zoom are offered when supported. No product database is contacted by default. Online lookup is disabled pending provider confirmation and activation; when enabled, it is always user-initiated. Add custom watchlist terms and check them against the editable label text. The watchlist is saved locally when browser storage is available; labels are not saved. Label OCR defaults to locally served Tesseract WASM (English, Lithuanian or Polish). An optional experimental PP-OCRv6 Small engine uses two same-origin ONNX models and a CPU WASM worker. OCR assets are downloaded only when recognition is requested. UPC-E is expanded to UPC-A before validation; the Android lab provides a local scanner and explicit website handoff. See [native and browser barcode workflow](docs/native-barcode.md). A valid barcode does not identify a product or establish ingredient safety.

```sh
npm run check
npm run typecheck
npm test
npm run build
npm audit --audit-level=high
npx playwright install chromium
npm run test:e2e
```

The browser tests check local manual validation, synthetic camera and rotated photo decoding, no-match handling, optional camera controls, permission denial, cancellation, synthetic label recognition, same-origin requests, mocked online lookup and offline operation after warming the local engines. Playwright builds a separate test-only output directory with otherwise-disabled lookup enabled; no CI test contacts live product databases. Real phone camera reliability and latency still require manual testing. The production build is static. Cloudflare Workers Static Assets deployment is opt-in after CI verification; see the setup guide. No provider lookup is enabled in the production artifact.
