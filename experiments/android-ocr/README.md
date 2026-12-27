# Ingredient OCR Lab — experimental Android benchmark

Separate from the production PWA. No production code, deployment credentials,
account, database, network inference, or watchlist changes. **Not a medical or
allergy safety tool.** This is a raw transcription and performance experiment.

## Install and test

1. Download the `ingredient-ocr-lab-arm64` artifact from the Android OCR Lab
   GitHub Actions run. Extract the ZIP and verify the included APK SHA-256 if
   possible. Install the debug APK on an ARM64 Android 9+ device only if you
   trust the build. New CI debug signing keys can require uninstalling an older
   experimental APK first, which removes imported models.
2. Select a close-up crop of a label (crop in your gallery first). The app
   normalizes orientation and limits the long edge to 2048 pixels, saving a
   temporary PNG for both engines. There is deliberately no in-app camera/crop
   or ingredient matching yet.
3. Start with **Run Google ML Kit**. The Latin model is bundled. No model
   download is needed. The SDK may use Google Play Services for metrics/updates;
   use airplane mode for this experiment. The APK does not request INTERNET.
4. For GLM-OCR, download these two files using your browser, then import them
   with the corresponding buttons. The app checks official published SHA-256
   hashes and copies the files into app-private storage (allow at least 3 GB
   free including your original downloads). You may delete the original
   downloads once imported.
   - [GLM-OCR-Q8_0.gguf (950 MB)](https://huggingface.co/ggml-org/GLM-OCR-GGUF/blob/main/GLM-OCR-Q8_0.gguf)
   - [mmproj-GLM-OCR-Q8_0.gguf (484 MB)](https://huggingface.co/ggml-org/GLM-OCR-GGUF/blob/main/mmproj-GLM-OCR-Q8_0.gguf)
5. Select **Run GLM-OCR Q8 (CPU)**. It starts a bundled native llama.cpp
   experimental multimodal CLI with four CPU threads, greedy decoding,
   4096 context, 1024 output-token cap and 180-second timeout. The prompt is
   GLM-OCR's documented text recognition prompt. A capped or unsuccessful run
   is marked incomplete. CPU-only is intentional initially to establish a
   baseline; GPU, memory profiling and PP-OCRv6 Medium are follow-up experiments.
6. Compare uncorrected output against the actual printed label, and run the
   existing PWA on the same saved crop. Record engine, device, timing, crop
   dimensions, missing terms, added terms, and exact ingredients. PWA internal
   preprocessing differs, so this is not yet a controlled model-only comparison.
   Compare cold-start and repeated timings separately. Model import time is
   excluded. The app does not automatically upload or persist result text.
7. Delete imported models with the supplied button or uninstall the lab. Clear
   the app's cache to remove transient images after an abnormal termination.

## Build and verification

The standalone Gradle project uses AGP 8.7.3, Gradle 8.9, Java 17, Android
SDK 35, NDK 28.2.13676358, and a pinned llama.cpp revision
`3c13a6e30951f860e91391cc898ed1407daa3c73`. The workflow builds a debug ARM64
APK without model files, verifies its signature and absence of INTERNET
permission, and uploads an APK and SHA-256. No upload of user photographs.
The source patch sends generated tokens directly to stdout, and marks token
budget exhaustion as an error. This uses a development CLI and is not
production infrastructure.

The app has not yet been verified on physical Android hardware. Running the
native executable from the installed native-library directory, ML Kit SDK
behavior, memory, latency and OCR accuracy must be tested on-device.

## Upstream attribution

- GLM-OCR: [MIT model, Apache-2.0 SDK](https://github.com/zai-org/GLM-OCR)
- GGUF weights: [ggml-org conversion](https://huggingface.co/ggml-org/GLM-OCR-GGUF)
- [llama.cpp](https://github.com/ggml-org/llama.cpp) (MIT; license shipped with APK)
- Google [ML Kit Text Recognition v2](https://developers.google.com/ml-kit/vision/text-recognition/v2/android),
  [terms and privacy](https://developers.google.com/ml-kit/terms). This SDK is
  not an open-source model, and Google documents metrics collection.
