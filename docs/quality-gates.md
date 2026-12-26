# Quality gates

Targets are initial engineering hypotheses, not measured performance. Validate on real Android and iOS devices, including an older/budget phone; document hardware, browser, network and cold/warm cache distinctions.

## Performance targets

- Initial app shell usable within 1 second on a representative device/network (warm and cold tracked separately); target <= 100 KiB compressed initial JS excluding deferred scanner/OCR.
- Matching typical labels within 20 ms; test large input limits.
- Target barcode decoding within 1 second once a suitable in-focus barcode is visible; measure success rate and latency, not just best cases.
- Online lookup target 2 seconds, excluding provider outages; handle timeout, offline and rate limits.
- Warm OCR target 5 seconds for a cropped readable label, with progress and cancellation; measure first-run downloads separately and keep UI responsive.
- No scanner or OCR code/model download until requested; cache language files; release video tracks and bound image dimensions, cache size and worker lifetime.

## Functional and safety test matrix

- Android Chrome and iOS Safari, normal tab and home-screen app; Android Firefox and desktop fallback.
- EAN-13, EAN-8, UPC-A, UPC-E, leading zeros and malformed/check-digit handling; duplicate scan suppression.
- Camera permission denial, interruption, background/foreground, cancellation and repeated scanning.
- OCR: small text, glare, curved labels, English/Lithuanian/Polish, wrong text and incomplete crops; compare against human transcription. Report false negatives and uncertain recognition; no safety verdicts.
- Matching: case, diacritics, exact phrases, aliases, overlapping terms, nested lists, E-numbers, false substring matches, trace statements, unknown ingredients.
- Missing/partial/malformed API data, HTTP 429/503, offline cache, stale records.
- Settings persistence, clear/reset, import and export, corrupted/oversized imports.
- Keyboard, screen reader, contrast, readable results and labelled controls.
- Network inspection: confirm watchlists, images, OCR and results are not transmitted.

## CI baseline once code exists

PR checks: formatting, lint, type checking, deterministic unit tests, production build, browser smoke tests, dependency review/vulnerability checks and automated accessibility checks. Pin actions to reviewed immutable SHAs; configure Dependabot for npm and GitHub Actions once manifests exist. Use read-only default workflow permissions. Do not deploy from untrusted PRs. Record manual device and security tests separately: CI success alone does not demonstrate real-camera/OCR reliability.
