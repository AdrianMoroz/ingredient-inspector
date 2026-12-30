# Personal signing: experimental Vulkan ARM64 lab

The protected Android OCR Lab Personal Signing workflow can sign either the
CPU-only lab or the experimental dual-worker Vulkan vision lab. The
existing android-signing environment, key, certificate fingerprint and
publication acknowledgement are unchanged. No signing credentials are
exposed to the Vulkan build or to pull requests.

For Vulkan signing, the Vulkan build workflow and this signing change must
both be reviewed and merged into main first. A successful PR artifact is
**not** eligible. To test before merge, continue using local signing.

## GitHub Actions procedure

1. On the exact current main commit, confirm the normal website CI passed.
2. Run **Android OCR full benchmark** on main and wait for success.
3. Run **Android GLM Vulkan vision experiment** on main and wait for success.
   Copy its workflow run ID (the number in the run URL, not the PR number).
4. Open **Android OCR Lab Personal Signing**, choose Run workflow on main,
   set candidate_type to vulkan, enter the Vulkan workflow run ID, select
   benchmark (or offline/both), and explicitly acknowledge that the signed
   output is downloadable from the public repository.
5. Where configured, approve the protected android-signing environment after
   reviewing the source commit, source run and hashes in the preflight
   summary. Download the signed artifact with vulkan in its name.
6. Verify SHA256SUMS and the expected signer fingerprint before installation.
   The benchmark filename is ingredient-ocr-lab-vulkan-benchmark-arm64.apk.
   It updates the same existing benchmark application if the signatures
   match. The CPU backend remains the default.

For ordinary CPU candidates, select cpu (the default) and use the normal
unsigned candidate run from Android OCR Lab. Both choices require current
main, the matching manual build workflow, website CI and full benchmark,
the exact artifact ID/digest, matching archive metadata, fixed file names,
APK hashes and alignment, and expected signing certificate. A new commit
requires new build evidence. Expired, wrong-branch, PR, mixed CPU/Vulkan,
and stale artifacts are rejected. The signing runner still does not build
or check out source code.

A signed Vulkan APK is only a personal experimental build, not a verified
production release. CI and signing do not prove GPU stability, output
accuracy or speed on the phone.
