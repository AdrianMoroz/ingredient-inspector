# On-device label OCR experiment

The prototype reads a local JPEG, PNG or WebP file using Tesseract.js 7 and WebAssembly. A camera capture input and an existing-file input are both offered; manual text entry remains available. Results are editable and are not an ingredient safety verdict.

## Asset and resource boundaries

- Dependencies and language data originate from the npm lockfile. The build copies the browser worker, three CPU-specific LSTM cores and English, Lithuanian and Polish language data to the static site's own origin. There are no CDN runtime dependencies. Compressed language bytes are served as opaque .traineddata files, rather than .gz URLs that some static servers label as HTTP transport compression. Tesseract detects compression from the file signature and decompresses locally.
- The OCR worker and selected model are loaded only when the user explicitly starts recognition, not at page startup. The generated static OCR folder is approximately 19 MiB total; a single cold session needs one core (roughly 4 MiB before transport compression), a worker and one compressed model (roughly 2–3 MiB), not all variants.
- A dedicated supervisor worker contains the Tesseract client and its recognition worker. The UI can cancel the session, and a 150-second deadline, mode switch, unmount or page hide terminates the supervisor.
- Files are limited to 16 MiB. The user can draw a selection or adjust its edges with keyboard-accessible controls; the crop is taken from the decoded original before resizing. OCR can enlarge crops up to 3× and whole photos up to 2×, with a 3600-pixel edge and 6-million-pixel processing limit. The crop is processed twice: percentile contrast stretch and edge sharpening, then an unenhanced reading. Selected regions use single-block segmentation. The original reading is shown separately if it differs; a watchlist hit in either reading must be verified against the label. The app does not combine or guess missing words. This does not bound the browser's initial compressed-image decode allocation. Low-memory device behavior needs real testing.
- No image or recognized text is intentionally persisted or uploaded. The production service worker caches static OCR engine and selected language files when requested. Tesseract’s own model cache is disabled to avoid duplicate storage. Recognition text lives only in the page session, including while editing the watchlist, and is discarded on reload or replaced when starting another OCR job.
- Only a single selected recognition language is used. INCI terminology is not always English; mixed scripts, tiny letters, glare, curved labels and unusual typefaces may cause omissions. No fuzzy matching or automatic ingredient-region detection is present yet. A larger Tesseract model did not materially improve an informal low-resolution reflective cosmetic label benchmark, whereas crop + contrast enhancement recovered a missed watchlist term. A browser-native OCR API is not consistently available; evaluate a self-hosted PaddleOCR/ONNX Web pipeline against real label samples before choosing a replacement.
- Before public deployment, review dependency and model license notices and configure a restrictive Content Security Policy compatible with local WebAssembly, workers and local blob image URLs.

## Manual test plan

On Android Chrome and iOS Safari (including a low-memory phone):

1. Open the prototype and select Label OCR; confirm no model is downloaded before clicking Read ingredients from photo.
2. Take a close, well-lit photo of a cream label containing geraniol; compare every ingredient with the packaging. Try English/INCI, Lithuanian and Polish separately.
3. Choose an existing photo; draw around the complete ingredient list (including its last line), check selection reset, compare both OCR readings, and verify editing, rotation handling, permission/picker cancellation and clear failure messages. Verify unsupported formats such as HEIC fail without blocking manual entry.
4. Record cold and warm time-to-result, peak memory where observable, responsiveness and energy use. Check behavior with a slow network and after first-use model caching.
5. Cancel during loading and during recognition, switch modes, and background the page. Confirm no result arrives after cancellation and subsequent attempts work.
6. Inspect network activity: no image upload, no third-party URL, no unselected language downloads. Review local storage for only model data, not label contents.

A successful synthetic browser test is not a substitute for these device and accuracy checks. Until real labels are verified, this remains a feasibility experiment.

## Experimental PP-OCRv6 Small engine

The optional engine uses PaddlePaddle's PP-OCRv6 Small detection and recognition ONNX models (Apache-2.0) with pinned ONNX Runtime Web 1.24.3. The build obtains two upstream archives, verifies their exact sizes and SHA-256 digests, extracts only known entries, and prepares the CTC dictionary and CPU WASM runtime. The browser never contacts the upstream model host. All assets are served same-origin, deferred, and covered by the same service-worker integrity checks; first use downloads approximately 44 MB before compression. The default engine remains Tesseract. No JavaScript string evaluation, cross-origin isolation, external CDN, WebGPU, backend, or telemetry is added. The worker uses one CPU thread and is terminable with the existing cancel/timeout controls.

This is not the full desktop PaddleOCR pipeline: it approximates DB text regions using connected components and principal-axis expansion, then recognizes each local region using CTC. It has no document rectification, advanced contour/perspective processing, or calibrated certainty estimates. It reads original and enhanced images separately. The detector is bounded to a 1920-pixel edge and 128 regions; unusually dense labels may require a tighter crop. OffscreenCanvas and createImageBitmap inside workers are needed. Do not equate no match with no allergen. Desktop OCR benchmarks do not establish browser recognition or device speed. Test Android and iOS devices, especially low-memory phones, with multiple real cosmetic and food labels before making the engine default.
