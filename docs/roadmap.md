# Roadmap

## Phase 0 — Specification

- Review product, privacy, architecture, and quality requirements in this PR.
- Owner chooses an open-source software license (MIT or AGPL-3.0 are candidates; no final license yet). Branding remains deferred.

## Phase 1 — Technical proof of concept

- Scaffold TypeScript frontend and real CI checks; lock dependencies and establish Dependabot.
- Build minimal barcode and on-device OCR experiments.
- Measure real-device reliability, warm/cold latency, asset size and memory.
- Clarify direct browser access/identification with Open Beauty Facts and Open Food Facts; assess sample products from local shops.
- Decide whether lookup is feasible without a backend, and choose libraries based on results.

## Phase 2 — Minimal product

- Deterministic matching and local watchlist with tests.
- Barcode lookup adapter and source evidence implemented behind an opt-in build flag; obtain provider confirmation and test in browsers before enabling. Product-name search remains future work (check current separate search API availability and terms).
- Mobile UX, accessibility and localisation; no accounts or tracking.
- Test Messenger and other in-app browser views on Android and iOS, including camera access, file picker, worker support, storage isolation and home-screen installation. Browser help, capability checks and manual fallbacks are implemented in the prototype; verify them on devices without attempting to bypass host restrictions.

## Phase 3 — PWA and release readiness

- Install manifest and versioned offline asset handling implemented; validate on real devices. Data export/import remains planned.
- Security, performance and real-device acceptance checks.
- Review licensing, notices and privacy documentation.
- Static deployment workflow and security headers configured; owner must create a Direct Upload Pages project, add credentials, enable deployment, and verify the hosted prototype.

Do not consider the app suitable for public release until result wording, privacy behaviour and real-device tests are reviewed.
