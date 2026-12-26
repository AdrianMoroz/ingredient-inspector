# Threat model and privacy requirements

## Assets and trust boundaries

Ingredient watchlists may reveal sensitive health-related preferences. Treat them as private. Camera frames, OCR images/text and matches are processed locally; ordinary network metadata and explicit search queries/barcodes may be visible to static hosting and product lookup providers. Browser storage is not encrypted by the app and cannot protect against a compromised browser profile, malicious scripts, extensions or device access.

## Threats and mitigations to validate

| Threat                              | Required control                                                                                                                                                                              |
| ----------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| XSS or malicious API/import text    | Render text safely, validate external and imported data, reject oversized payloads, prohibit unsafe HTML insertion; test adversarial inputs.                                                  |
| Dependency or deployment compromise | Lock dependencies, review updates, least-privilege CI, immutable action pins, dependency vulnerability checks, protected release environment and MFA. Do not expose secrets to pull requests. |
| Camera access beyond expected use   | Ask only when needed; video only, stop all tracks on success, cancel, route exit, backgrounding and errors; test actual camera release.                                                       |
| Photo or watchlist leakage          | No telemetry or remote scripts; same-origin assets; allowlisted provider connections; verify network traffic during OCR and matching.                                                         |
| Host compromise / browser scripts   | Dedicated origin; HTTPS, restrictive CSP, frame restrictions, appropriate Permissions-Policy and Referrer-Policy. Test WASM and worker compatibility without enabling broad unsafe-eval.      |
| Stale or poisoned cached records    | Bound and validate caches; expose data origin and freshness; handle invalid records and service-worker updates.                                                                               |
| Local data loss or access by others | Export/import/reset; no history by default; explain that storage is origin- and browser-specific and may be cleared or accessible on shared devices.                                          |
| False reassurance                   | Never claim safety or absence; show missing data and uncertain OCR distinctly; remind users to check current packaging.                                                                       |

Privacy policy before public release must describe actual data flows and hosting/provider metadata honestly. No claims of complete anonymity or guaranteed safety.

## Security reporting

Until a private reporting channel is established, do not post personal watchlists, photos, credentials, or exploitable vulnerability details in public issues. Document a private disclosure method prior to public beta.
