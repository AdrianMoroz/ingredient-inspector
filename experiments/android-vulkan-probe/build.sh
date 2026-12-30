#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")"
: "${ANDROID_HOME:?Set ANDROID_HOME}"
: "${1:?Provide an absolute temporary output directory}"
out="$1"
[[ "$out" = /* && ! -e "$out" ]] || { echo "Output must be a new absolute directory"; exit 1; }
sdk="$ANDROID_HOME/platforms/android-35/android.jar"
bt="$ANDROID_HOME/build-tools/35.0.0"
ndk="$ANDROID_HOME/ndk/29.0.14206865"
cc="$ndk/toolchains/llvm/prebuilt/linux-x86_64/bin/aarch64-linux-android29-clang"
mkdir -p "$out"/{classes,dex,host-tests,pack/lib/arm64-v8a,reports}

java -version
javac --release 8 -d "$out/host-tests" src/ProbeResult.java tests/ProbeResultTest.java
java -cp "$out/host-tests" lt.adrianmoroz.vulkanprobe.ProbeResultTest
glslangValidator --version
glslangValidator -V --target-env vulkan1.0 -o "$out/probe.spv" src/probe.comp
spirv-val --target-env vulkan1.0 "$out/probe.spv"
python3 - "$out" <<'PY'
import pathlib, struct, sys
p = pathlib.Path(sys.argv[1])
data = (p / "probe.spv").read_bytes()
assert 20 <= len(data) <= 65536 and len(data) % 4 == 0
words = struct.unpack("<" + "I" * (len(data)//4), data)
assert words[0] == 0x07230203
(p / "probe_shader.h").write_text("#include <stdint.h>\nstatic const uint32_t probe_shader[] = {\n"
    + ",".join(hex(w) + "u" for w in words) + "\n};\n")
PY

native="$out/pack/lib/arm64-v8a/libvulkanprobe.so"
"$cc" --version
"$cc" -std=c17 -O2 -Wall -Wextra -Werror -fPIE -pie -fstack-protector-strong \
    -Wl,-z,relro,-z,now,-z,noexecstack,-z,max-page-size=16384 \
    -I"$out" src/probe.c -lvulkan -o "$native"
readelf -h "$native" > "$out/reports/elf-header.txt"
readelf -d "$native" > "$out/reports/elf-dynamic.txt"
readelf -Wl "$native" > "$out/reports/elf-segments.txt"
grep -q AArch64 "$out/reports/elf-header.txt"
grep -Fq 'Shared library: [libvulkan.so]' "$out/reports/elf-dynamic.txt"
python3 - "$out/reports/elf-dynamic.txt" "$out/reports/elf-segments.txt" <<'PY'
import pathlib, re, sys
dynamic, segments = (pathlib.Path(p).read_text() for p in sys.argv[1:])
needed = set(re.findall(r"Shared library: \[([^\]]+)\]", dynamic))
assert "libvulkan.so" in needed and needed <= {"libvulkan.so", "libc.so", "libdl.so", "libm.so"}, needed
assert "TEXTREL" not in dynamic and "RPATH" not in dynamic and "RUNPATH" not in dynamic
loads = [l.split() for l in segments.splitlines() if l.strip().startswith("LOAD ")]
assert loads and all(int(l[-1], 16) >= 16384 for l in loads), loads
assert not any("E" in l.split()[-2] for l in segments.splitlines() if "GNU_STACK" in l), segments
PY

javac --release 8 -cp "$sdk" -d "$out/classes" src/ProbeActivity.java src/ProbeResult.java
"$bt/d8" --lib "$sdk" --min-api 29 --output "$out/dex" "$out"/classes/lt/adrianmoroz/vulkanprobe/*.class
"$bt/aapt2" link -I "$sdk" --manifest src/AndroidManifest.xml -o "$out/base.apk"
cp "$out/dex/classes.dex" "$out/pack/"
(cd "$out/pack"; zip -q "$out/base.apk" classes.dex lib/arm64-v8a/libvulkanprobe.so)
"$bt/zipalign" -P 16 -f 4 "$out/base.apk" "$out/ingredient-vulkan-probe-arm64-unsigned.apk"
apk="$out/ingredient-vulkan-probe-arm64-unsigned.apk"
"$bt/zipalign" -c -P 16 4 "$apk"
"$bt/aapt" dump permissions "$apk" > "$out/reports/permissions.txt"
"$bt/aapt" dump xmltree "$apk" AndroidManifest.xml > "$out/reports/manifest.txt"
"$bt/aapt" dump badging "$apk" > "$out/reports/badging.txt"
python3 tests/check_package.py "$apk" "$out/reports/permissions.txt" "$out/reports/manifest.txt"
(cd "$out"; sha256sum ingredient-vulkan-probe-arm64-unsigned.apk > reports/SHA256SUMS)
