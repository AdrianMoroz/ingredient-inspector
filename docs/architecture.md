# Proposed architecture (subject to technical validation)

## Browser boundary

Static HTML/CSS/JavaScript served over HTTPS. Candidate stack: Preact, TypeScript, Vite; ZXing-C++ WebAssembly (evaluate barcode-detector and Quagga2); Tesseract.js in a dedicated worker; IndexedDB; Vitest and Playwright. No framework or dependency versions are selected until the scaffold is evaluated.

Keep decoding, product-provider adapters, OCR, matching and storage separate from UI. Use deterministic matching with Unicode normalization, case handling, phrase boundaries, explicit aliases, E-number normalization where relevant, and evidence spans. Do not equate vaguely similar ingredients; fuzzy matches, if introduced, are suggestions rather than definitive detections.

## Data flow

- Barcode/photo/pasted text -> local decoding or text extraction -> local matching against watchlist -> visible evidence.
- Online lookup -> provider adapter -> validate response and extract source fields -> local matching.
- Watchlist -> versioned local storage only. Opt-in export to a user-selected file; validate imports, bound size and recover from invalid data.
- The initial lookup keeps only the current result in memory; no persistent product cache, scan history or photos. Any later public product cache must be bounded and expose freshness.

## Data providers

A read-only v3 adapter and explicitly submitted barcode lookup panel exist for Open Beauty Facts and Open Food Facts. They are disabled by default until the activation checklist in [product lookup](product-lookup.md) is satisfied. Open Products Facts is a later option. Contact the maintainers regarding browser-compatible identification, CORS, current rate limits and permission for direct browser use: browsers may not allow setting the required custom User-Agent reliably. Do not circumvent restrictions or use an unapproved public proxy. If direct lookup is not permitted, consider static ODbL-compliant data packs or local label/manual mode; introduce a backend only after explicit project-owner approval.

Use explicit search submission, deduplicate scans, respect endpoint limits, avoid scraping, and handle missing, stale or rate-limited data. Provider requests must not include the watchlist, OCR text, photos or matching results. Product names and barcodes are sent only for online lookup.

Review ODbL and image licensing separately from the software license; attribute sources on results and document distribution obligations. Avoid external product imagery in the first version.

## Distribution

GitHub Actions should test and build a reproducible artifact; Cloudflare Pages is the proposed static host. Deploy the tested build using a narrowly scoped deployment credential in a protected deployment workflow only after owner approval. Do not configure production hosting yet. Serve application scripts, WASM, worker and OCR language assets from the application origin, not third-party CDNs.

Service worker: build-generated, version-specific allowlist and integrity hashes; precache only the small shell, cache barcode and OCR files on demand, and allow existing sessions to finish before activation. See [PWA design](pwa.md). Do not promise offline first-run OCR availability.
