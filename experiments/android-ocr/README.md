# Ingredient OCR Lab — experimental Android benchmark

Separate from the production PWA. No production code, deployment credentials,
account, network inference or sync with the browser watchlist. **Research only,
not an allergy safety tool. Install only a reviewed, locally signed test candidate.**

## Checking a label

Add ingredients to **My watchlist**. Each build flavor keeps up to 50 names
in private app preferences until removed or app data is cleared. Paste text
directly or choose a photo, then run a single ML Kit or GLM reading and
select **Review text and check ingredients**. Comparison runs and partial
readings stay in the lab. Only watchlist names are saved by the checker.
Review the original package even when there are no matches.

## Two isolated build flavors

- **offline** (`lt.adrianmoroz.ocrbench`): GLM-OCR, native llama.cpp and the local ZXing Core barcode decoder;
  no Google ML Kit dependency.
- **benchmark** (`lt.adrianmoroz.ocrbench.benchmark`): includes the bundled
  Latin ML Kit model for comparison. Google documents SDK metrics collection;
  airplane mode prevents live connectivity during testing but does not prove
  that metrics cannot later be sent via Google Play Services.
- Both explicitly remove INTERNET and ACCESS_NETWORK_STATE from their manifests;
  the final package gate inspects all requested privileges and exported
  components, and rejects unexpected ones (including merged library entries).
  Both flavors request CAMERA only when the user explicitly starts barcode scanning;
  photo and manual entry do not require it. No broad storage permission, root,
  accessibility, or boot receiver of our own.
  The file picker requests local files, but content providers are not under
  this app's control. Backups are disabled, including explicit Android 12+ cloud and device-transfer exclusions, and checked in CI.

Both flavors include the experimental local barcode scanner and optional browser
handoff; see [native barcode workflow](../../docs/native-barcode.md). Version
0.6-experiment adds independent vision threads and precise resource-stop diagnostics while retaining the same
application IDs as before.

## Safeguards

- One job at a time; model import capped, free-space preflight and 512 MiB
  free-space reserve, SHA-256 verified before atomic replacement and before
  native inference. Failed import preserves the prior model.
- Bound source image dimensions and pixels; both flavors keep an in-memory
  high-detail image (up to 4096 pixels on the longest edge and 8 megapixels,
  only with sufficient memory). The fast reading and GLM PNG remain capped at
  2048 pixels. The photo is decoded once; no persistent URI grant or extra
  image cache. PNG replacement is transactional; replacing/clearing a photo
  clears both results.
- Native subprocess with allowlisted arguments, no shell, default four CPU threads, 4096
  context, 1024 output-token cap, default 180-second inference timeout (configurable to 900 seconds), bounded output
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

## ML Kit quality experiment (benchmark flavor only)

- Optionally drag a rectangle around the entire ingredient list, including its
  final line. Use whole photo to reset. The crop affects both engines; changing it
  invalidates old results. GLM uses at most 2048px on the longest edge, cropping
  the retained high-detail source before downscaling when available.
- **Fast** reads the 2048px baseline (or its selected crop). **High detail**
  reads the larger retained image (or its crop); if memory is insufficient at
  selection time, this is the same resolution as fast mode.
- **Compare** reads the same high-detail region three times: original pixels,
  grayscale with a conservative percentile contrast stretch, and independently
  sharpened grayscale. Each reading is shown separately with OCR/preprocessing
  time, never silently corrected or combined. Enhancements can make OCR worse.
  A partial comparison is marked as such if another pass stops or is cancelled.
- One ML Kit recognizer per job, reused across variants; no parallel inference.
  Memory/thermal checks run between passes, preprocessing checks cancellation
  per row, and an outstanding SDK task prevents a new job after a timeout.
  Neither improved speed nor accuracy is guaranteed until tested on actual
  devices. Use the packaging as ground truth, never treat a missing match as
  evidence of absence.

## GLM performance lab (both flavors)

The CPU worker stays cold and re-verifies both Q8 files every run. No model,
prompt, context capacity, output cap, or safety threshold is reduced. Select a
photo (and optionally a crop), then set generation, vision encoder and prompt
batch threads independently (2/4/6/8), optional batch and microbatch size
(Default/128/256/512/1024), Flash Attention (auto/off/on; forced modes are
experimental), and native timeout (180/300/600/900 seconds). The default is
four threads for each, upstream batch default, Flash Attention auto, 180 seconds.
CPU and vision GPU offload are explicitly disabled.

Native progress markers report load, image processing, vision encoding, media
decode, generation, first-token latency and emitted token counts. The UI shows
a live partial transcription about once a second; it is incomplete until the
worker exits successfully with a nonempty result, completion marker and confirmed
native vision thread count.
Timeouts, cancellations, resource stops, nonzero exits and output truncation
remain incomplete. Diagnostics contain metadata only (no image, OCR output,
or raw native logs) and can be saved explicitly to a user-selected document.
The Android local-provider request is a hint, not a guarantee about that
provider's behavior. Native logs and cropped PNG are deleted after the job.
A longer timeout does not bypass foreground cancellation, thermal or memory
checks. The report includes the first memory snapshot and the exact snapshot
that triggered the watchdog (available and required memory, OS low-memory flag,
OS threshold, total system memory and thermal status). Thresholds are unchanged:
4 GiB preflight, 1 GiB during native inference, or Android low-memory flag;
moderate thermal status also stops the job.

For a reproducible device benchmark, use the same physical label and photo,
crop, model and prompt for all comparisons. Run default settings, then vary
one control at a time (threads first, then batch and Flash Attention). For example,
compare 4 generation / 4 vision / 4 batch against 4 generation / 8 vision / 4 batch
with default batch size and auto Flash Attention, using the same crop. Repeat
at least three times with cool hardware. Record total and native elapsed time,
first-token latency, tokens/s, minimum available memory, peak thermal status
and completion reason. Compare the transcription against verified label text,
including exact expected and absent ingredient terms; measure character/word
error rates and missed or spurious watchlist matches. Never treat a partial
reading or no match as proof of absence. Crop changes are a separate comparison
because they change the image supplied to the model.

Vulkan/OpenCL/ARM instruction-specific builds and a persistent model worker are
follow-up experiments, not enabled in this candidate. GPU backends require
device/driver, ABI, ELF and memory/thermal review and accuracy comparisons with
the same Q8 files; warm workers require a bounded foreground lifetime and safe
model integrity handling. Do not infer a speedup or equivalent accuracy before
the device benchmark.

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

This is a candidate-build workflow, **not a public APK release workflow**. The dependency locks and SHA-256 verification metadata were generated by successful ARM64 and x86_64 CI builds and matched byte-for-byte. CI now requires strict verification against this initial baseline. Matching hashes establish consistency, not independent upstream provenance; the dependency baseline still needs source/provenance review before distribution. Normal CI uploads review evidence only. A manually dispatched run on `main`
can opt in to an unsigned ARM64 candidate for personal testing. Ordinary CI uses disposable keys for internal tests only. Local signing
keeps the dedicated test key on the owner's computer; an optional separate
manual signing workflow can use protected environment secrets after explicit
owner review. Its signed artifacts are public-repository downloads, not a
public release. See [personal device test instructions](DEVICE-TEST.md).
Public distribution is not approved by these checks.
OSV checks cover Maven runtime coordinates and are not an exhaustive audit.

The normal emulator smoke test does not run the multi-GB model. The separate
`Android OCR Full Benchmark` workflow runs on PRs touching its harness or
workflow (and can be manually dispatched once available on the default branch).
It downloads the two public model files on the runner, verifies the pinned
SHA-256 hashes, installs the benchmark debug flavor in an 8 GiB x86_64 emulator,
disables guest Wi-Fi and mobile data, and streams the weights into the app's
private directory. The app still re-verifies the files before every GLM job.
No production permissions, memory guards, default timeout, or model output limits
are relaxed. The harness injects two synthetic bitmaps, then uses the actual
activity's ML Kit and GLM buttons, checks expected and absent terms, observes
native cancellation and output cleanup, and confirms a post-cancel run.
It also checks expected and absent terms in GLM and all three cropped ML Kit modes
using a synthetic label with distractor text below the crop.
It records wall time, sampled available system memory, app PSS and native
process RSS when observable. Fixture injection bypasses the photo picker and
model import UI; their coverage is separate. This does not establish real
ARM64 performance, thermal behavior, or allergy safety. No private photographs,
APK files, or model weights are committed or included in review artifacts.

## Upstream attribution

- GLM-OCR: [MIT model, Apache-2.0 SDK](https://github.com/zai-org/GLM-OCR)
- GGUF weights: [ggml-org conversion](https://huggingface.co/ggml-org/GLM-OCR-GGUF)
- [llama.cpp](https://github.com/ggml-org/llama.cpp) (MIT; license shipped with APK)
- Google [ML Kit Text Recognition v2](https://developers.google.com/ml-kit/vision/text-recognition/v2/android),
  [terms and privacy](https://developers.google.com/ml-kit/terms). This SDK is
  not an open-source model, and Google documents metrics collection.

### Vulkan vision experiment (ARM64 only, separate unsigned candidate)

The standalone Vulkan probe on the Nord 4 (Adreno 732) verified 128/128
integer compute results in 207 ms. This does not establish neural-network
operator support or performance. The separate **Android GLM Vulkan vision
experiment** workflow packages the existing CPU worker and a second Vulkan
worker built from the same pinned upstream revision, without changing the
Q8 model, projector, prompt, crop, or decoding settings. Ordinary builds
remain CPU-only. No permissions, network services or model downloads are added.

Download the unsigned experiment artifact only from a successful run.
Verify its SHA256SUMS, then sign the desired APK locally with the existing
lab signing key. The experiment has the same application IDs and version as
the existing lab variants, so it is an in-place update when signed with the
same certificate, not a new independent app. Do not mix offline and benchmark
variants. This workflow does not use or change the protected signing pipeline.

CPU is the default. Select Vulkan explicitly in the vision backend selector;
the Vulkan child selects a single Vulkan device or fails, keeping text model
layers, KV cache and text operation offload on CPU. The projector scheduler
may still execute unsupported individual operators on CPU. The diagnostics
confirm projector initialization, not the percentage of GPU operations.
Existing resource watchdogs, timeout, cancellation, input/output limits,
hash verification and partial-result handling remain in effect. If a run
fails, select CPU manually; there is no automatic retry.

For a comparison, use an identical photo, crop, Q8 pair, flash setting, batch
size and thread settings (4 generation, 8 vision, 4 batch is a useful starting
point on the Nord 4). Run CPU and Vulkan separately with a cool device,
record stage timings, minimum available memory, peak thermal status, completion
and verified ingredient transcription. Keep incomplete results separate.
A successful CI build is not evidence that the actual GPU inference is stable,
accurate or faster. Do not promote this experiment before real-device tests.
