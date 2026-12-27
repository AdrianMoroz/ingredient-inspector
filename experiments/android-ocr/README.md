# Ingredient OCR Lab — experimental Android benchmark

Separate from the production PWA. No production code, deployment credentials,
account, database, network inference, or watchlist changes. **Research only,
not an allergy safety tool. Do not install an experimental APK yet.**

## Two isolated build flavors

- **offline** (`lt.adrianmoroz.ocrbench`): GLM-OCR and native llama.cpp only;
  no Google ML Kit dependency.
- **benchmark** (`lt.adrianmoroz.ocrbench.benchmark`): includes the bundled
  Latin ML Kit model for comparison. Google documents SDK metrics collection;
  airplane mode prevents live connectivity during testing but does not prove
  that metrics cannot later be sent via Google Play Services.
- Both explicitly remove INTERNET and ACCESS_NETWORK_STATE from their manifests;
  the final package gate inspects all requested privileges and exported
  components, and rejects unexpected ones (including merged library entries).
  No broad storage permission, root, accessibility, or boot receiver of our own.
  The file picker requests local files, but content providers are not under
  this app's control. Backups are disabled in the source and checked in CI.

## Safeguards

- One job at a time; model import capped, free-space preflight and 512 MiB
  free-space reserve, SHA-256 verified before atomic replacement and before
  native inference. Failed import preserves the prior model.
- Bound source image dimensions, decode and resize to 2048 pixels, transactional
  PNG replacement, clear both result views when replacing or clearing a photo.
- Native subprocess with fixed arguments, no shell, four CPU threads, 4096
  context, 1024 output-token cap, 180-second inference timeout, bounded output
  files and failure/empty/truncation reporting. The patched native worker
  checks its parent PID and requests a parent-death signal.
- GLM requires at least 4 GiB available memory before loading, monitors memory
  availability and thermal status while running, and stops if memory falls
  below 1 GiB or Android reports moderate thermal throttling. These conservative
  parameters are experimental; they are not a hard per-process RAM ceiling.
- On backgrounding, the app requests cancellation, terminates its native
  process, and waits for the task to finish before permitting another.
  ML Kit cancellation is cooperative: its result is discarded, but native SDK
  processing may take time to stop. A blocked content provider can also delay
  cancellation. Startup cleanup removes abandoned temporary files from this
  app's own directories. Force-stop/uninstall remain recovery options.
- Two fixed model hashes from the published ggml-org file metadata:
  [GLM-OCR-Q8_0 (950 MB)](https://huggingface.co/ggml-org/GLM-OCR-GGUF/blob/main/GLM-OCR-Q8_0.gguf)
  and [vision (484 MB)](https://huggingface.co/ggml-org/GLM-OCR-GGUF/blob/main/mmproj-GLM-OCR-Q8_0.gguf).
  Allow at least 3.5 GB free when including the original downloads.

## Review and release gate

The workflow uses Gradle 8.9 with a published distribution hash, AGP 8.7.3,
JDK 17, Android SDK 35, NDK 29.0.14206865 and pinned llama.cpp revision
`3c13a6e30951f860e91391cc898ed1407daa3c73`. It builds ARM64 candidates
(Android 10+) and an x86_64 emulator-only build. Server and RPC backends
are disabled. It verifies non-debuggable release manifests, ephemeral test
signatures, architecture, native worker imports, 16 KiB ELF alignment,
and non-executable stacks; runs Gradle lint and model-import regression tests;
checks resolved Maven runtime coordinates against OSV; installs and launches
both flavors on an emulator without model files; then probes the native CLI
from an instrumented offline debug app, force-stops/uninstalls packages.

This is a candidate-build workflow, **not an APK release workflow**. The first
dependency resolution produces candidate lockfiles and SHA-256 verification
metadata for review; they are not a trust root and must be independently
reviewed and committed before strict verification can run. CI uploads review
evidence only, never APKs. Signing uses disposable CI keys for internal tests,
not a stable release identity. A dedicated user-controlled signing key,
complete dependency review (including build tools and native code), successful
checks, and a separate release decision are required before distribution.
OSV checks cover Maven runtime coordinates and are not an exhaustive audit.

The emulator does not run the multi-GB model, and does not establish real
ARM64 performance, memory or thermal behavior on a phone. Physical-device
testing is deferred until the previous checks pass. No private photographs
or model weights are committed or uploaded to CI.

## Upstream attribution

- GLM-OCR: [MIT model, Apache-2.0 SDK](https://github.com/zai-org/GLM-OCR)
- GGUF weights: [ggml-org conversion](https://huggingface.co/ggml-org/GLM-OCR-GGUF)
- [llama.cpp](https://github.com/ggml-org/llama.cpp) (MIT; license shipped with APK)
- Google [ML Kit Text Recognition v2](https://developers.google.com/ml-kit/vision/text-recognition/v2/android),
  [terms and privacy](https://developers.google.com/ml-kit/terms). This SDK is
  not an open-source model, and Google documents metrics collection.
