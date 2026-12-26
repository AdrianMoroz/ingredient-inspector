# On-device label OCR experiment

The prototype reads a local JPEG, PNG or WebP file using Tesseract.js 7 and WebAssembly. A camera capture input and an existing-file input are both offered; manual text entry remains available. Results are editable and are not an ingredient safety verdict.

## Asset and resource boundaries

- Dependencies and language data originate from the npm lockfile. The build copies the browser worker, three CPU-specific LSTM cores and English, Lithuanian and Polish language data to the static site's own origin. There are no CDN runtime dependencies. Compressed language bytes are served as opaque .traineddata files, rather than .gz URLs that some static servers label as HTTP transport compression. Tesseract detects compression from the file signature and decompresses locally.
- The OCR worker and selected model are loaded after image selection, not at page startup. The generated static OCR folder is approximately 19 MiB total; a single cold session needs one core (roughly 4 MiB before transport compression), a worker and one compressed model (roughly 2–3 MiB), not all variants.
- A dedicated supervisor worker contains the Tesseract client and its recognition worker. The UI can cancel the session, and a 90-second deadline, mode switch, unmount or page hide terminates the supervisor.
- Files are limited to 16 MiB and the longest edge of the normalized PNG is limited to 2500 pixels. This does not bound the browser's initial compressed-image decode allocation. Low-memory device behavior needs real testing.
- No image or recognized text is intentionally persisted or uploaded. The production service worker caches static OCR engine and selected language files when requested. Tesseract’s own model cache is disabled to avoid duplicate storage. Recognition text lives only in the page session, including while editing the watchlist, and is discarded on reload or replaced when starting another OCR job.
- Only a single selected recognition language is used. INCI terminology is not always English; mixed scripts, tiny letters, glare, curved labels and unusual typefaces may cause omissions. No fuzzy matching or ingredient detection is present yet.
- Before public deployment, review dependency and model license notices and configure a restrictive Content Security Policy compatible with local WebAssembly, workers and local blob image URLs.

## Manual test plan

On Android Chrome and iOS Safari (including a low-memory phone):

1. Open the prototype and select Label OCR; confirm no model is downloaded before choosing a photo.
2. Take a close, well-lit photo of a cream label containing geraniol; compare every ingredient with the packaging. Try English/INCI, Lithuanian and Polish separately.
3. Choose an existing photo. Verify editing, rotation handling, permission/picker cancellation and clear failure messages. Verify unsupported formats such as HEIC fail without blocking manual entry.
4. Record cold and warm time-to-result, peak memory where observable, responsiveness and energy use. Check behavior with a slow network and after first-use model caching.
5. Cancel during loading and during recognition, switch modes, and background the page. Confirm no result arrives after cancellation and subsequent attempts work.
6. Inspect network activity: no image upload, no third-party URL, no unselected language downloads. Review local storage for only model data, not label contents.

A successful synthetic browser test is not a substitute for these device and accuracy checks. Until real labels are verified, this remains a feasibility experiment.
