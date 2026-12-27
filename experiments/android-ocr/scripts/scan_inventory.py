"""Check public Maven runtime coordinates against OSV. Errors fail closed."""
import json
import sys
import urllib.request

source, output = sys.argv[1:]
inventory = json.load(open(source, encoding="utf-8"))
packages = sorted({(x["group"] + ":" + x["name"], x["version"])
                   for v in inventory.values() for x in v})
assert packages, "No runtime coordinates resolved"
queries = [{"package": {"ecosystem": "Maven", "name": name}, "version": version}
           for name, version in packages]
req = urllib.request.Request("https://api.osv.dev/v1/querybatch",
                             data=json.dumps({"queries": queries}).encode(),
                             headers={"Content-Type": "application/json"})
with urllib.request.urlopen(req, timeout=60) as response:
    result = json.load(response)["results"]
assert len(result) == len(packages), "Incomplete OSV response"
findings = [{"package": name, "version": version, "advisories": item.get("vulns", [])}
            for (name, version), item in zip(packages, result) if item.get("vulns")]
with open(output, "w", encoding="utf-8") as f:
    json.dump({"queried": len(packages), "findings": findings,
               "scope": "Resolved Maven runtime dependencies only; does not cover all native or build-tool vulnerabilities"}, f, indent=2)
print(f"OSV: {len(packages)} public runtime coordinates, {len(findings)} with advisories")
if findings:
    sys.exit("Review all findings before allowing an APK artifact")
