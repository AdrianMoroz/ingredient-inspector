#!/usr/bin/env bash
set -euo pipefail
# Caller supplies the pinned checkout and Android NDK directory.
root="$(cd "$(dirname "$0")/.." && pwd)"
src="$(cd "$1" && pwd)"
ndk="$(cd "$2" && pwd)"
abi="${3:-arm64-v8a}"
[[ "$abi" == arm64-v8a || "$abi" == x86_64 ]]
mode="${4:-cpu}"
[[ "$mode" == cpu || ( "$mode" == dual && "$abi" == arm64-v8a ) ]]
build="$src/build-ocr-lab-$abi"
python3 "$root/scripts/patch_cli.py" "$src/tools/mtmd/mtmd-cli.cpp"
cmake -S "$src" -B "$build" -G Ninja \
  -DCMAKE_TOOLCHAIN_FILE="$ndk/build/cmake/android.toolchain.cmake" \
  -DANDROID_ABI="$abi" -DANDROID_PLATFORM=android-29 \
  -DANDROID_STL=c++_static -DCMAKE_BUILD_TYPE=Release \
  -DBUILD_SHARED_LIBS=OFF -DGGML_NATIVE=OFF -DGGML_OPENMP=OFF \
  -DGGML_VULKAN=OFF -DGGML_RPC=OFF -DGGML_LLAMAFILE=OFF -DGGML_BACKEND_DL=OFF -DGGML_CPU_ALL_VARIANTS=OFF \
  -DLLAMA_OPENSSL=OFF -DLLAMA_BUILD_TESTS=OFF \
  -DLLAMA_BUILD_EXAMPLES=OFF -DLLAMA_BUILD_TOOLS=ON -DLLAMA_BUILD_SERVER=OFF
cmake --build "$build" --target llama-mtmd-cli --parallel 2
out="$root/app/src/main/jniLibs/$abi"
mkdir -p "$out"
install -m 755 "$build/bin/llama-mtmd-cli" "$out/libocrcli.so"
# Android installs .so-named native payloads in the executable native library directory.
# Inspect architecture and dynamic dependencies; there must be no bundled shared runtime dependency.
readelf -h "$out/libocrcli.so"
readelf -d "$out/libocrcli.so"
if [[ "$mode" == dual ]]; then
  sysroot="$ndk/toolchains/llvm/prebuilt/linux-x86_64/sysroot"
  headers="$(cd "${OCR_VULKAN_HEADERS:?Pinned Vulkan headers required for dual mode}" && pwd)"
  test -f "$headers/vulkan/vulkan.h"
  test -f "$headers/vulkan/vulkan.hpp"
  test -f "$sysroot/usr/lib/aarch64-linux-android/29/libvulkan.so"
  vkbuild="$src/build-ocr-lab-vulkan-$abi"
  cmake -S "$src" -B "$vkbuild" -G Ninja \
    -DCMAKE_TOOLCHAIN_FILE="$ndk/build/cmake/android.toolchain.cmake" \
    -DANDROID_ABI="$abi" -DANDROID_PLATFORM=android-29 \
    -DANDROID_STL=c++_static -DCMAKE_BUILD_TYPE=Release \
    -DBUILD_SHARED_LIBS=OFF -DGGML_NATIVE=OFF -DGGML_OPENMP=OFF \
    -DGGML_RPC=OFF -DGGML_LLAMAFILE=OFF -DGGML_BACKEND_DL=OFF -DGGML_CPU_ALL_VARIANTS=OFF \
    -DLLAMA_OPENSSL=OFF -DLLAMA_BUILD_TESTS=OFF \
    -DLLAMA_BUILD_EXAMPLES=OFF -DLLAMA_BUILD_TOOLS=ON -DLLAMA_BUILD_SERVER=OFF \
    -DGGML_VULKAN=ON -DGGML_VULKAN_SHADERC_SHARED=OFF \
    -DVulkan_INCLUDE_DIR="$headers" \
    -DVulkan_LIBRARY="$sysroot/usr/lib/aarch64-linux-android/29/libvulkan.so"
  cmake --build "$vkbuild" --target llama-mtmd-cli --parallel 2
  install -m 755 "$vkbuild/bin/llama-mtmd-cli" "$out/libocrcli_vulkan.so"
  readelf -h "$out/libocrcli_vulkan.so"
  readelf -d "$out/libocrcli_vulkan.so"
fi
