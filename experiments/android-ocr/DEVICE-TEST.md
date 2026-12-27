# Personal Android device test (ARM64)

Research only: this is an OCR engine lab, not a finished ingredient checker.
An incomplete or incorrect transcription is possible with either engine.
Do not use the output as proof that an allergen is absent.

## Review snapshot (2026-12-27)

- Upstream llama.cpp commit `3c13a6e30951f860e91391cc898ed1407daa3c73`
  is [release b13731](https://github.com/ggml-org/llama.cpp/releases/tag/b13731),
  marked Verified by GitHub. It postdates the published fixed releases in the
  [upstream advisory list](https://github.com/ggml-org/llama.cpp/security/advisories/).
  This is a version/provenance check, not a complete native source audit.
  RPC/server builds are disabled; model files are accepted only at fixed hashes.
- The [conversion card](https://huggingface.co/ggml-org/GLM-OCR-GGUF)
  attributes the weights to zai-org/GLM-OCR. Published file SHA-256 values match
  the app constants and the successful CI download. This does not independently
  reproduce the conversion or prove model accuracy.
- [Gradle 8.9 binary distribution checksum](https://gradle.org/release-checksums/)
  matches the workflow. Checkout and upload-artifact references are full upstream
  commit IDs. The Android SDK/NDK are resolved through Google's SDK manager.
  Maven lockfiles and SHA-256 metadata are enforced; most transitive hashes
  were originally established by CI, not verified against independent signatures.
- The offline flavor contains no Google SDK runtime dependency; benchmark includes
  bundled Latin ML Kit. [Google's ML Kit terms](https://developers.google.com/ml-kit/terms)
  describe on-device input/output processing and collection of SDK metrics.
  Prefer offline flavor for strict privacy, and airplane mode for benchmark tests.
- CI verified release manifests, native ABI, PIE/stack/page alignment, strict
  dependencies, OSV runtime inventory, and x86 emulator startup. Full inference
  and cancellation passed on x86 synthetic labels. ARM64 native inference,
  OEM behavior, battery and thermals remain untested. No absolute safety guarantee.

## Build and download

1. From the repository's Actions tab, select **Android OCR Lab**, Run workflow,
   branch `main`, and enable `prepare_unsigned_candidate`.
2. Wait for **both** ARM64 and x86 jobs to pass. Also require the Full Benchmark
   and PWA verification for the reviewed source revision to have passed.
3. Download `android-ocr-arm64-unsigned-candidate` from that exact run.
   This is an unsigned artifact in a public repository, not a private release.
   No keys, model weights, user photos or signed APKs are uploaded.
4. Extract to a clean directory, compare BUILD-INFO.txt with the reviewed
   source commit and run, examine manifest and OSV reports, and verify checksums.
   Do not sign if the commit, permissions, hashes or results differ.

## Sign on your own computer (one-time key)

Install a trusted JDK 17 (or Android Studio's JDK) and Android SDK Build Tools
35.0.0 from the official Android SDK Manager. Use an ordinary terminal.
Generate a dedicated lab key in a private folder **outside the repository**:

```sh
keytool -genkeypair -v -keystore ingredient-ocr-lab.p12 -storetype PKCS12 -alias ingredient-ocr-lab -keyalg RSA -keysize 3072 -validity 10000 -dname "CN=Ingredient OCR Lab Personal Test"
```

Choose a strong unique password when prompted. Keep an encrypted backup of the
keystore and password separately. Never paste passwords or upload the keystore
to chat, GitHub, CI, or a release. Reuse this key when updating the lab.

From the extracted artifact directory, verify both files:

- Bash: `sha256sum -c SHA256SUMS`
- Windows PowerShell: run `Get-FileHash -Algorithm SHA256 *.apk` and compare
  each full hash with the corresponding line in SHA256SUMS.

Use the SDK's `apksigner` executable (on Windows, `apksigner.bat`;
typically under `%LOCALAPPDATA%\Android\Sdk\build-tools\35.0.0`).
Replace the keystore path below with your actual private path. Sign only the
flavor(s) you intend to use; these examples assume the build-tools directory
is on PATH. The inputs have already been zipaligned by CI.

```sh
apksigner sign --ks /path/to/ingredient-ocr-lab.p12 --ks-key-alias ingredient-ocr-lab --out ingredient-ocr-lab-offline-arm64.apk ingredient-ocr-lab-offline-arm64-unsigned.apk
apksigner verify --verbose --print-certs ingredient-ocr-lab-offline-arm64.apk
apksigner sign --ks /path/to/ingredient-ocr-lab.p12 --ks-key-alias ingredient-ocr-lab --out ingredient-ocr-lab-benchmark-arm64.apk ingredient-ocr-lab-benchmark-arm64-unsigned.apk
apksigner verify --verbose --print-certs ingredient-ocr-lab-benchmark-arm64.apk
```

Confirm the certificate SHA-256 matches your own key:
`keytool -list -v -keystore /path/to/ingredient-ocr-lab.p12 -alias ingredient-ocr-lab`.
Record the signed APK SHA-256 before transfer; do not modify it after signing.
See [Android apksigner documentation](https://developer.android.com/tools/apksigner).
Do not install an unsigned or CI-test-signed APK.

## First device session

- Keep Play Protect enabled. Stop if Android gives an unexpected security
  warning or the app requests unexpected permissions. Use the normal Android
  package installer, and revoke the install-unknown-apps permission afterwards.
- Start with **one** flavor. Offline and benchmark are distinct package IDs;
  benchmark has both engines and is the convenient comparison choice. It does
  not need the offline app installed, and each stores its own model copies.
- Download [model](https://huggingface.co/ggml-org/GLM-OCR-GGUF/blob/main/GLM-OCR-Q8_0.gguf)
  and [vision projector](https://huggingface.co/ggml-org/GLM-OCR-GGUF/blob/main/mmproj-GLM-OCR-Q8_0.gguf)
  using your browser, not the lab. Keep at least 3.5 GB free for originals and imports.
  Import both through the app; it verifies the complete SHA-256 before accepting.
- Use airplane mode for the comparison, select a cropped ingredient picture,
  run ML Kit (benchmark only) and GLM separately. Start with one scan and let
  the phone cool between trials. Note wall time, transcription, omissions and
  whether the device stays responsive. Stop on unusual heat or instability;
  cancel or force-stop via App info if needed. Avoid running multiple tests in
  parallel. The experiment is CPU-only, with conservative resource guards.
- To remove all local lab models/photos, clear app storage or uninstall. Original
  downloads remain in Downloads until manually deleted. No root or USB debugging
  is required for basic testing.

Public release requires a separate decision and a broader review.
