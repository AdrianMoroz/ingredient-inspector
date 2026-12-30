# Ingredient Vulkan Probe (phase 2)

Separate, ARM64-only Android APK, package `lt.adrianmoroz.vulkanprobe`.
It can coexist with both Ingredient OCR Lab flavors. It does not include
llama.cpp, ML Kit, camera access, models, watchlists, internet permission,
services or analytics. It does not change the PWA or the CPU APK.

The launcher runs a private native subprocess on explicit request. It lists
device name, vendor/device IDs (not unique identifiers), Vulkan API and raw
driver version, advertised memory heaps, and (where queryable) shader FP16/int8
capabilities. Heap size is not free RAM. It selects a physical GPU with a compute
queue (not a CPU implementation), submits one 128-element integer shader,
and checks every result. A normal exit and final success marker are both
required. A pass establishes basic compute only, **not** GLM support or speed.
No driver update, developer options or root needed.

The Java watchdog checks system available memory (1 GiB minimum for this tiny
probe; Android low-memory flag/threshold also honored), thermal status
(moderate or higher stops), and foreground state. It imposes a 15-second
deadline, bounded displayed diagnostics and forced termination, with a 2-second
native fence wait and parent-death guard. Native driver calls can still hang
or fail; process termination is best-effort, not a hard GPU/driver safety
guarantee. Do not retry if the worker has not exited. Force-stop/uninstall
if needed. Diagnostic output is private temporary text, removed at the end;
an abnormal whole-app death can leave it in private cache. Copying results
uses the system clipboard explicitly. No product images or OCR text enter this app.

## CI / test

The workflow uses the existing pinned Android SDK/NDK versions, the NDK's C
Vulkan headers and system loader, and Ubuntu repository shader compiler/validator
(versions logged; not bit-for-bit pinned). It compiles SPIR-V, runs host result
policy tests, compiles the worker and Java launcher, and inspects the final
unsigned APK/ELF. No app signing credentials, model downloads, deployment or
production APK changes. The workflow does not claim GPU execution on CI.

After reviewing successful CI, download the unsigned artifact and compare its
SHA-256 with the report. On your trusted Ubuntu machine, use your existing
personal signing key (same key is optional, because this APK has a separate ID):

```bash
"$HOME/Android/Sdk/build-tools/35.0.0/apksigner" sign \
  --ks "$HOME/android-signing/ingredient-ocr-lab.p12" \
  --ks-key-alias ingredient-ocr-lab \
  --out ingredient-vulkan-probe-arm64.apk \
  ingredient-vulkan-probe-arm64-unsigned.apk

"$HOME/Android/Sdk/build-tools/35.0.0/apksigner" verify --verbose --print-certs \
  ingredient-vulkan-probe-arm64.apk
```

Install only the personally verified signed APK. Launch **Ingredient Vulkan
Probe**, keep it foregrounded, tap **Run GPU test**, and copy diagnostics.
Uninstalling this separate app does not affect Ingredient OCR Lab.

If the test passes, the next independently reviewed experiment can target
multimodal-only GPU offload with identical Q8 weights and CPU text generation.
Do not infer model accuracy or performance from this test.
