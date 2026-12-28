# Camera barcode experiment

The initial experiment uses the reader-only ZXing-C++ WebAssembly build via zxing-wasm. The decoder worker and WASM are fetched from the app origin only after the user starts the camera or selects a barcode image. The camera requests video, not audio, with a preference for the rear camera. No images or barcode values are uploaded.

- Supported camera and photo formats: EAN-13, EAN-8, UPC-A and UPC-E. UPC-E is expanded to UPC-A before validation; manual eight-digit input is GTIN-8 unless explicitly expanded.
- Limit processing to one frame in flight, with at least 150 ms between attempts and a 1920-pixel maximum edge. Prefer a 1920 × 1080 rear camera; use full frames and centre regions after missed detections. ZXing uses its accuracy-oriented search and rotation/inversion support.
- Request continuous autofocus and expose a flashlight control only when the camera reports support; camera controls remain best-effort.
- Offer a local JPEG, PNG or WebP photo fallback (16 MiB, 3600-pixel maximum edge), including when live camera access is unavailable.
- Stop tracks, worker and pending timers on success, explicit stop, navigation/backgrounding and decoder error; discard camera streams that arrive after cancellation.
- Validate format and check digit; deduplicate equivalent GTINs, compare native browser and ZXing candidates when supported, and require explicit selection of different photo candidates. A native decoder failure never prevents ZXing from running. Offer camera selection, refocus and zoom where exposed by the browser.
- Manual barcode entry remains available.

## Initial verification

The build produces 7.90 kB gzip initial JavaScript, 43.69 kB uncompressed worker JavaScript, and 958.79 kB uncompressed WASM (418.90 kB gzip). These are build sizes, not device performance measurements. The default hosting configuration and actual transfer sizes have not been tested.

A synthetic EAN-13 fixture decoded successfully with the local WASM engine. Automated browser tests exercise the real decoder with a synthetic canvas camera, rotated photo, blank frames and photos, optional camera controls, permission denial and cancellation; CI must verify them. Physical camera focus, lighting, speed, memory, battery and iOS/Android compatibility are still unverified.

## Real-device test plan

1. Open a local or approved HTTPS preview on iOS Safari and Android Chrome.
2. Scan a sample of EAN-13, EAN-8 and UPC-A products in varied lighting and orientations.
3. Record time to first scan, success/failure, repeated scans, cold/warm decoder loading, and camera indicator behaviour on success, cancel and backgrounding.
4. Verify no off-origin requests occur while scanning, and check the photo and manual entry fallbacks. Try small, curved, glossy and low-contrast labels; include the entire barcode and quiet zones. Record whether torch and autofocus controls are available.

Before distributing the built application, review and include the applicable zxing-wasm (MIT), ZXing-C++ (Apache-2.0) and bundled dependency notices; the project's own license remains undecided. No production deployment is part of this experiment.

The Android lab now has a separate local barcode scanner and explicit website handoff. See [native and browser barcode workflow](native-barcode.md).
