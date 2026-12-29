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
keystore and password separately. Never paste passwords into chat, commit a
keystore, or upload it to an artifact or release. Reuse this key when updating
the lab. Manual local signing keeps the key entirely off CI and remains an
option. If you explicitly accept the additional CI trust boundary, the
dedicated optional signing workflow below uses protected environment secrets.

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

## Optional CI signing (owner only)

The normal CI and PR workflows still use disposable keys. The separate
**Android OCR Lab Personal Signing** workflow has no pull request trigger.
It signs only the aligned unsigned candidate produced by a successful
manual main-branch Android OCR Lab run, for the exact commit of the signing
workflow. Website CI and a manually dispatched full OCR benchmark must also
have passed for that same main commit. A preflight job validates the immutable
artifact ID, archive digest, expected filenames, build metadata and APK
checksums; the signing job downloads the exact same bytes on a fresh runner,
without checking out or building source code. It uses official Android Build
Tools 35.0.0, verifies the configured certificate before signing and the
signature and alignment afterward. Signing keys do not appear in artifacts.

**Important:** this repository is public. Signed APK artifacts may be
downloadable by other signed-in GitHub users during their seven-day retention.
They are research candidates, not a public release or a safety certification.
If that is not acceptable, use the local signing method. A compromised
authorized workflow or runner could access the dedicated signing key when it
is used; environment protection mitigates but does not eliminate that risk.
Never use a production or shared key. Retain the encrypted local copy.

### One-time setup (after the signing workflow is reviewed and merged)

1. In GitHub Settings → Environments, create **android-signing**. Restrict
   deployment branches to the selected branch `main` only. Require your
   approval as a reviewer; for a sole maintainer, allow self-review. Disable
   administrator bypass if available. Confirm these rules on the environment
   before adding any secrets. The workflow cannot independently audit the
   environment approval configuration.
2. Add the following **environment** secrets, not repository secrets:
   - `ANDROID_SIGNING_KEYSTORE_BASE64`: Base64 encoding of your dedicated
     existing PKCS12 keystore (alias `ingredient-ocr-lab`).
   - `ANDROID_SIGNING_KEYSTORE_PASSWORD`: its password (the PKCS12 key and
     store use the same password).
3. Add environment variable `ANDROID_SIGNING_CERT_SHA256` with the lowercase
   64-character SHA-256 certificate fingerprint (no colon separators). Compare
   with the fingerprint you obtained from your local key/apksigner, not an
   arbitrary downloaded APK. Set environment variable
   `ANDROID_SIGNING_ENABLED` to `true` only after review.

On Ubuntu, if GitHub CLI is installed and authenticated as the repository
owner, you may add the two secrets without printing their values:

```sh
base64 -w 0 "$HOME/android-signing/ingredient-ocr-lab.p12" | gh secret set ANDROID_SIGNING_KEYSTORE_BASE64 --env android-signing --repo AdrianMoroz/ingredient-inspector
gh secret set ANDROID_SIGNING_KEYSTORE_PASSWORD --env android-signing --repo AdrianMoroz/ingredient-inspector
```

The second command prompts for the password. Base64 is not encryption;
GitHub encrypts the submitted secret. Do not copy Base64 output into chats,
files in the repository or ordinary Actions variables.

### Each signing run

1. On the exact reviewed `main` commit, confirm website CI is green. Manually
   run **Android OCR Full Benchmark** on main and wait for success.
2. Manually run **Android OCR Lab** on main with
   `prepare_unsigned_candidate` enabled. Wait for both ABI jobs to pass.
3. Copy the numeric run ID from the Android OCR Lab run URL. Manually run
   **Android OCR Lab Personal Signing** on main, enter the ID, select the flavor
   (benchmark is the default), and acknowledge the public-repository artifact.
4. Review the preflight summary, commit, unsigned build reports and checksums.
   Only approve the `android-signing` environment job if these match. If main
   advanced, rebuild and retest for the new commit instead.
5. Download `android-ocr-arm64-signed-personal-<signing-run-id>`. Verify
   `SHA256SUMS`, `SIGNER-CERT-SHA256.txt`, and `BUILD-INFO.txt`; independently
   verify the APK signature and signer on your computer before installing.
   Reusing the same key and package ID permits updates without uninstalling
   the lab. If Android rejects an update, do not bypass the warning.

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

## System Back

- Try both the navigation button and the edge gesture. From Home, open the photo lab and go back. Home should reappear. A second Back should leave the app.
- Enter a sample label, open the watchlist, and return using Back. If the keyboard is open, dismiss it first. Check that the draft survives. From results, Back should restore the editor.
- During OCR, press Back to cancel. Once the operation stops, press Back again to return home. Leaving the barcode scanner should release the camera.
