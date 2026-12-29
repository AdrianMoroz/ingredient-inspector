# GLM-OCR Android Vulkan feasibility probe

The production PWA and existing CPU Android lab are unchanged. This workflow
cross-compiles the pinned upstream multimodal worker for ARM64 Android API 29,
with Vulkan enabled and the same CPU build restrictions as the lab. It uses
the official Khronos Vulkan-Headers 1.4.372 commit
`b32b336a4e540ca06c830c48deee337b6f5bca20` for both C and C++ headers and
retains the NDK's Android API 29 system Vulkan loader stub. The initial NDK-only
probe failed compiling `ggml-vulkan-types.h`: `vulkan/vulkan.hpp` was absent
from the NDK headers (version 275). Upstream's pinned
Shaderc, glslang, SPIRV-Tools and SPIRV-Headers source archive SHA-256 manifest
is printed in the build log; the upstream build verifies these hashes.

This is intentionally **compile-only**: no APK, model, signing environment,
secret, runtime execution, release artifact or consumer dependency change.
The build output stays on an ephemeral runner. The existing APK ELF allowlist
is not relaxed. A failure is useful evidence of build/header/toolchain
incompatibility; a successful compile establishes neither GPU support nor
speed, stability, privacy or accurate OCR on a physical device.

The next gate is a separate, opt-in native worker (CPU remains the default)
that targets vision encoder offload while text generation remains CPU-only.
Before distributing a candidate, review additional licenses, dependencies and
native ELF imports, confirm explicit backend selection and report actual
offload rather than silently classifying a CPU fallback as GPU. Test memory,
thermal status, cancellation, process teardown and repeated scans on real
ARM64 devices, including unsupported-device fallback. Compare fixed Q8 weights
and identical input crops against the CPU baseline for transcription error and
expected/absent ingredient terms. No general accuracy or speed claim is
appropriate until those checks pass.
