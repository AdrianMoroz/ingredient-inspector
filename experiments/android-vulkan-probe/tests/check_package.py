"""Reject unexpected package contents, privileges and exported components."""
import pathlib
import re
import sys
import zipfile

apk, perm, manifest = map(pathlib.Path, sys.argv[1:])
permissions = perm.read_text()
assert "uses-permission" not in permissions, permissions
xml = manifest.read_text()
assert 'package="lt.adrianmoroz.vulkanprobe"' in xml, xml
assert xml.count("E: activity ") == 1, xml
for tag in ("service", "provider", "receiver", "activity-alias", "uses-permission"):
    assert f"E: {tag} " not in xml, xml
for flag in ("allowBackup", "debuggable", "usesCleartextTraffic"):
    assert re.search(r"android:" + flag + r"\([^)]*\)=\(type 0x12\)0x0(?:\s|$)", xml), xml
assert len(re.findall(r"android:exported\(", xml)) == 1, xml
assert re.search(r"android:exported\([^)]*\)=\(type 0x12\)0xffffffff(?:\s|$)", xml), xml
assert 'lt.adrianmoroz.vulkanprobe.ProbeActivity' in xml or '".ProbeActivity"' in xml, xml
with zipfile.ZipFile(apk) as z:
    names = z.namelist()
    assert len(names) == len(set(names))
    assert set(names) <= {"AndroidManifest.xml", "resources.arsc", "classes.dex",
                          "lib/arm64-v8a/libvulkanprobe.so"}, names
    assert {"AndroidManifest.xml", "classes.dex", "lib/arm64-v8a/libvulkanprobe.so"} <= set(names)
print("APK package gate passed")
