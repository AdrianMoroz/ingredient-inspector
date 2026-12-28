"""Fail closed on unexpected manifest privileges and non-release packages."""
import re
import subprocess
import sys
import xml.etree.ElementTree as ET
import zipfile

analyzer, aapt2, apk, flavor = sys.argv[1:]
xml = subprocess.check_output([analyzer, "manifest", "print", apk], text=True)
root = ET.fromstring(xml)
ns = "{http://schemas.android.com/apk/res/android}"
app = root.find("application")
assert app is not None
assert app.get(ns + "debuggable", "false") == "false", "Debuggable release"
assert app.get(ns + "allowBackup") == "false", "Backup enabled"
assert app.get(ns + "fullBackupContent") == "false", "Legacy backup enabled"
# AAPT2 can shorten resource paths in release APKs. Resolve the actual
# manifest reference, not the source filename or an arbitrary XML in the ZIP.
ref = re.fullmatch(r"@(?:ref/)?(0x[0-9a-fA-F]+)", app.get(ns + "dataExtractionRules", ""))
assert ref, "Missing or invalid Android 12+ backup rules reference"
resource_id = int(ref.group(1), 16)
table = subprocess.check_output([aapt2, "dump", "resources", apk], text=True)
blocks = re.split(r"(?m)^\s*resource\s+(0x[0-9a-fA-F]+)\s+", table)
matches = [blocks[i + 1] for i in range(1, len(blocks), 2) if int(blocks[i], 16) == resource_id]
assert len(matches) == 1, f"Could not uniquely resolve backup resource {resource_id:#x}"
entry = matches[0]
files = re.findall(r"(?m)^\s*\(([^)]*)\)\s+\(file\)\s+(\S+)\s+type=XML\s*$", entry)
assert len(files) == 1 and files[0][0] == "", f"Unexpected backup resource configurations: {entry}"
assert len(re.findall(r"(?m)^\s*\([^)]*\)\s+", entry)) == 1, f"Unexpected alternate backup value: {entry}"
path = files[0][1]
with zipfile.ZipFile(apk) as archive:
    assert archive.namelist().count(path) == 1, f"Backup resource missing or duplicated: {path}"
print(f"Verified backup resource {resource_id:#x} -> {path}")
rules_xml = subprocess.check_output(
    [analyzer, "resources", "xml", "--file", "/" + path, apk], text=True
)
rules = ET.fromstring(rules_xml)
domains = ["root","file","database","sharedpref","external","device_root","device_file","device_database","device_sharedpref"]
assert rules.tag == "data-extraction-rules", "Invalid backup rules"
for section in ("cloud-backup", "device-transfer"):
    node = rules.find(section)
    assert node is not None, f"Missing backup section: {section}"
    assert {(el.get("domain"), el.get("path")) for el in node.findall("exclude")} == {(d, ".") for d in domains}, f"Incomplete exclusions: {section}"
    assert node.find("include") is None, f"Unexpected backup inclusion: {section}"
print(rules_xml)
assert app.get(ns + "usesCleartextTraffic") == "false", "Cleartext enabled"
package = "lt.adrianmoroz.ocrbench" + (".benchmark" if flavor == "benchmark" else "")
assert root.get("package") == package, "Wrong application ID"
allowed = {package + ".DYNAMIC_RECEIVER_NOT_EXPORTED_PERMISSION"} if flavor == "benchmark" else set()
runtime_allowed = {"android.permission.CAMERA"}
permissions = {el.get(ns + "name") for el in root if el.tag.startswith("uses-permission")}
assert permissions <= allowed | runtime_allowed, f"Unexpected permissions: {permissions - allowed - runtime_allowed}"
declared = {el.get(ns + "name"): el.get(ns + "protectionLevel") for el in root.findall("permission")}
assert declared.keys() <= allowed, f"Unexpected declared permissions: {declared.keys() - allowed}"
for name in permissions - runtime_allowed:
    assert declared.get(name) in ("0x2", "signature"), f"Non-signature permission: {name}"
exported = []
for element in app:
    if element.tag not in ("activity", "activity-alias", "receiver", "service", "provider"):
        continue
    name = element.get(ns + "name", "")
    if element.get(ns + "exported") == "true" or (
        element.get(ns + "exported") is None and element.find("intent-filter") is not None
    ):
        exported.append(name)
assert exported == ["lt.adrianmoroz.ocrbench.MainActivity"], f"Unexpected exported components: {exported}"
if flavor == "offline":
    assert not any(el.tag in ("service", "receiver", "provider") for el in app), "Unexpected background component in offline edition"
print("Verified merged manifest:", package, "permissions:", sorted(permissions), "exported:", exported)
print(xml)
