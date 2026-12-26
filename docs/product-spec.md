# Product specification

## Goal

Reduce the effort of locating specific, user-selected terms (e.g. geraniol) in dense ingredient lists, especially while shopping. Start with cosmetics and packaged food; the text-matching engine is category-independent.

## Non-negotiable requirements

- No account, app-set cookies, analytics, ads, subscription, mandatory installation or application backend.
- Watchlists and matching operate locally. Camera frames and OCR photos must never be uploaded.
- Optional home-screen installation and offline functionality after relevant assets have been downloaded.
- No health score, medical recommendation, or declaration that a product is safe.
- Performance and accessibility are features, not post-release cleanup.

## Core flows

- Watchlist: add arbitrary ingredient terms and optional aliases; edit, disable, delete, export, import and reset.
- Barcode: start camera deliberately; accept relevant retail formats; offer manual entry and image fallback. Stop the camera on success, exit or error.
- Label: photograph or select a local image, crop, OCR on-device, show editable recognised text, then inspect. Permit cancellation and manual paste.
- Product search: explicit submitted name query, distinguish product variants, select a result and show provenance.
- Results: highlight the exact matching evidence, distinguish reported ingredients from trace statements, show source and known freshness, and offer the next scan.

## Result semantics

| State                    | Meaning                                                                                 |
| ------------------------ | --------------------------------------------------------------------------------------- |
| Match found              | A selected term or reviewed alias appears in the available evidence.                    |
| No matches detected      | No selected term was identified in the available evidence; absence is not established.  |
| Insufficient information | Data is missing, unverified, unreadable or otherwise inadequate for a meaningful check. |

Uncertain OCR and possible matches must remain distinguishable from confirmed text matches. Never display a green safety verdict. Database timestamps are record modification times, not proof of current formulation.

## Initial accessibility and UX expectations

English, Lithuanian and Polish are target locales. Prefer a small number of large, labelled, thumb-friendly controls; support keyboard navigation and screen readers; no colour-only status. No compulsory onboarding. Start scanning within two taps from the home screen (excluding browser permission prompts). The first run may require OCR asset downloads, clearly disclosed.

## Non-goals

Health grading, diagnoses, dietary advice, calorie tracking, personalised recommendations, user accounts, cloud sync, cosmetics efficacy scoring, public profiles, and automatic submission of product corrections.
