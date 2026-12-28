# Native and browser barcode workflow

The Android OCR Lab adds a separate, non-exported barcode screen in both
flavors. It is an experiment, not a production Android application.

- Start rear-camera scanning explicitly. The only new requested permission is
  Android CAMERA; camera hardware and autofocus are optional features. Denial
  leaves manual entry and photo selection usable. Camera access is foreground
  only; stop, recognition, leaving the screen and errors release the preview.
- The scanner uses ZXing Core 3.5.3 (Apache-2.0) with a single bounded NV21
  preview buffer, a serial worker and a minimum 180 ms scan interval.
  It attempts continuous autofocus and optional flashlight controls. The
  isolated Android legacy camera API is used for this prototype; physical
  phone testing must verify focus, orientation, preview and lifecycle behavior.
- Select an existing photo via the local-only document picker. Decode at most
  3600 pixels per edge and 6 megapixels; retain only a luminance buffer for
  recognition. No photo persistence, broad storage permission or network
  permission. Photo results list distinct codes when multiple are detected;
  for live camera scanning, aim at one barcode at a time.
- Both platforms accept EAN-13, EAN-8, UPC-A and UPC-E. UPC-E is expanded to
  UPC-A and validated; manually entered eight-digit GTINs are treated as GTIN-8
  unless the user explicitly selects UPC-E expansion. GTIN-14 manual entry is
  supported, but ITF-14 camera decoding is not implemented. QR codes and
  arbitrary payloads are not interpreted as retail barcodes.
- Camera and photo work is bounded and local. Resource checks stop scanning
  when Android reports low available memory or moderate thermal throttling.
  Slow content providers or a decoder call may delay cooperative cancellation.
- A valid barcode may be explicitly copied to the system clipboard, or
  opened in the deployed Ingredient Inspector website using a strict
  URL fragment. It is not sent by the lab via a network request. The browser
  receives the number and may contact the site. No watchlist or photo is
  included. The PWA removes the fragment from the current history entry,
  validates the check digit again, and makes no lookup request on arrival.
- The production API gate and CSP remain unchanged. Until provider approval,
  users may explicitly navigate to the public provider product pages (external
  sites may use cookies) or inspect the current package with label OCR.
  The barcode itself does not establish a product match or allergy safety.

## Verification

The native decoder regression uses ZXing-generated clean EAN-13, EAN-8,
UPC-A and UPC-E codes, rotations, two distinct codes in one photo, a blank
image and a QR code. It runs in the offline emulator smoke test; the
same pure Java test can also run without Android using the pinned Core jar.
The GitHub workflow builds both ABI variants and checks the merged manifest,
including the exact CAMERA permission allowlist and non-exported activity.
No existing OCR safeguards or signing secrets are changed.

The native dependency is pinned and its jar, POM and parent POM SHA-256 values
were calculated from Maven Central downloads. Strict Gradle dependency
verification remains enabled. These hashes are a consistency baseline, not
an independent artifact provenance audit. A license notice is included in
the APK assets. No dependency binaries or private photos are committed.

Browser tests exercise UPC-E expansion, invalid values, local handoff and
absence of automatic provider requests. The existing camera tests remain
in place. Actual Nord and iOS hardware scanning, permission refusal,
flashlight behavior, cancellation/backgrounding and real mixed packaging
must still be checked before release.
