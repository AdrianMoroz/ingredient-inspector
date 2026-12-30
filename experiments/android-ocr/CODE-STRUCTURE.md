# Android OCR lab code boundaries

The Java sources remain in one package so the existing instrumentation can
exercise the same application entry points. Responsibilities are separated
without adding an Android framework or dependency:

- MainActivity: screen construction, photo/model selection, UI state,
  background job ownership, lifecycle cancellation and rendering results.
- GlmRunner: a single cold GLM inference run, including model verification,
  crop preparation, native command/worker ownership, resource sampling and
  cleanup. Progress and completion are delivered through callbacks; it does
  not modify views or dispatch UI work.
- GlmProfile: validated CPU/Vulkan settings, resource guard policy and fixed
  native diagnostic markers.
- GlmNativeOutput: bounded UTF-8 output reads and completion classification.
  An exit code alone is not proof of completion; the configured vision threads
  and backend must be confirmed.
- ModelFiles: pinned model hashes and size limits, verified import, hashing
  and storage reservation.
- CropPreview, ImageLimits, MlImageEnhancement: image/crop interaction
  and processing helpers.
- BarcodeActivity and RetailDecoder: barcode capture UI and decoding.
- FieldNotes, Watchlist and IngredientCheck: local review and watchlist
  matching.

The Activity retains its volatile cancellation and native child fields, and
its existing executor/global job guard. The runner is synchronous on that
worker and borrows the input bitmaps for the duration of the job. The runner
only recycles its own crop intermediates. Diagnostic exports remain
metadata-only; partial transcription must not be accepted as completed
evidence. The worker's resource guards, timeout settings, output limits,
pinned models, CPU/Vulkan arguments and temporary file cleanup are unchanged.

Run the existing Android OCR Lab CI for normal CPU builds and emulator smoke
tests. The dedicated Vulkan workflow also runs the pure Java GLM output tests
and validates the experimental ARM64 package. Full benchmark and physical
device testing are still needed to verify end-to-end equivalence.
