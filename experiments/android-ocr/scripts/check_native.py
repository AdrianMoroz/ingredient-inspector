"""Check ELF architecture, page alignment, non-executable stack and worker imports."""
import pathlib
import subprocess
import sys
import tempfile
import zipfile

apk, abi = sys.argv[1:]
arch = "AArch64" if abi == "arm64-v8a" else "Advanced Micro Devices X86-64"
with zipfile.ZipFile(apk) as archive, tempfile.TemporaryDirectory() as tmp:
    libs = [f for f in archive.namelist() if f.startswith("lib/") and f.endswith(".so")]
    assert f"lib/{abi}/libocrcli.so" in libs, "Native worker missing"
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
        if filename.endswith("/libocrcli.so"):
            assert "Position-Independent Executable" in header, "Worker is not PIE"
            dynamic = subprocess.check_output(["readelf", "-d", str(path)], text=True)
            imports = {line.split("[")[1].split("]")[0] for line in dynamic.splitlines() if "(NEEDED)" in line}
            assert imports <= {"libc.so", "libm.so", "libdl.so", "liblog.so"}, f"Unexpected worker imports: {imports}"
        print("Checked", filename)
