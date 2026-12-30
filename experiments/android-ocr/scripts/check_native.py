"""Check ELF architecture, page alignment, non-executable stack and worker imports."""
import pathlib
import subprocess
import sys
import tempfile
import zipfile

apk, abi = sys.argv[1:3]
assert len(sys.argv) in (3, 4)
dual = len(sys.argv) == 4 and sys.argv[3] == "dual"
assert len(sys.argv) == 3 or (dual and abi == "arm64-v8a")
arch = "AArch64" if abi == "arm64-v8a" else "Advanced Micro Devices X86-64"
with zipfile.ZipFile(apk) as archive, tempfile.TemporaryDirectory() as tmp:
    libs = [f for f in archive.namelist() if f.startswith("lib/") and f.endswith(".so")]
    assert f"lib/{abi}/libocrcli.so" in libs, "Native worker missing"
    assert (f"lib/{abi}/libocrcli_vulkan.so" in libs) == dual, "Unexpected or missing Vulkan worker"
    for filename in libs:
        assert filename.startswith(f"lib/{abi}/"), f"Unexpected ABI: {filename}"
        path = pathlib.Path(tmp) / pathlib.PurePosixPath(filename).name
        path.write_bytes(archive.read(filename))
        header = subprocess.check_output(["readelf", "-h", str(path)], text=True)
        assert arch in header, f"Wrong architecture: {filename}"
        programs = subprocess.check_output(["readelf", "-Wl", str(path)], text=True)
        for line in programs.splitlines():
            parts = line.split()
            if parts and parts[0] == "LOAD":
                assert int(parts[-1], 16) >= 0x4000, f"16 KiB alignment not satisfied: {filename}"
            if parts and parts[0] == "GNU_STACK":
                assert "E" not in "".join(parts[6:-1]), f"Executable stack: {filename}"
        if filename.endswith(("/libocrcli.so", "/libocrcli_vulkan.so")):
            assert "Position-Independent Executable" in header, "Worker is not PIE"
            dynamic = subprocess.check_output(["readelf", "-d", str(path)], text=True)
            imports = {line.split("[")[1].split("]")[0] for line in dynamic.splitlines() if "(NEEDED)" in line}
            vulkan = filename.endswith("/libocrcli_vulkan.so")
            permitted = {"libc.so", "libm.so", "libdl.so", "liblog.so"}
            if vulkan:
                permitted.add("libvulkan.so")
                assert "libvulkan.so" in imports, "Vulkan worker not linked to Vulkan"
            assert imports <= permitted, f"Unexpected worker imports: {imports}"
        print("Checked", filename)
