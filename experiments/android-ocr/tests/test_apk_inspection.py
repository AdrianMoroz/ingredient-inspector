"""Regression test for release resource shortening and fail-closed backup checks."""
import pathlib
import subprocess
import sys
import tempfile
import unittest
import zipfile

CHECKER = pathlib.Path(__file__).resolve().parents[1] / "scripts/check_apk.py"
RULES = CHECKER.parents[1] / "app/src/main/res/xml/no_backup.xml"


class BackupResourceTest(unittest.TestCase):
    def test_shortened_resource(self):
        with tempfile.TemporaryDirectory() as d:
            root = pathlib.Path(d)
            apk = root / "test.apk"
            with zipfile.ZipFile(apk, "w") as archive:
                archive.writestr("res/aB.xml", b"fixture")
            manifest = root / "manifest.xml"
            manifest.write_text("""<manifest xmlns:android="http://schemas.android.com/apk/res/android"
                package="lt.adrianmoroz.ocrbench"><uses-permission android:name="android.permission.CAMERA"/><application android:allowBackup="false"
                android:fullBackupContent="false" android:usesCleartextTraffic="false"
                android:dataExtractionRules="@ref/0x7f010000"><activity
                android:name="lt.adrianmoroz.ocrbench.MainActivity" android:exported="true"/>
                <activity android:name="lt.adrianmoroz.ocrbench.BarcodeActivity" android:exported="false"/>
                </application></manifest>""")
            table = root / "resources.txt"
            valid = "    resource 0x7f010000 xml/no_backup\n      () (file) res/aB.xml type=XML\n"
            table.write_text(valid)
            analyzer = root / "apkanalyzer"
            analyzer.write_text(
                f'#!/bin/sh\nif [ "$1" = manifest ]; then cat "{manifest}"; '
                f'elif [ "$4" = /res/aB.xml ]; then cat "{RULES}"; else exit 1; fi\n'
            )
            aapt = root / "aapt2"
            aapt.write_text(f'#!/bin/sh\ncat "{table}"\n')
            for script in (analyzer, aapt):
                script.chmod(0o755)
            command = [sys.executable, str(CHECKER), str(analyzer), str(aapt), str(apk), "offline"]
            result = subprocess.run(command, capture_output=True, text=True)
            self.assertEqual(result.returncode, 0, result.stderr)
            approved_manifest = manifest.read_text()
            for invalid_manifest in (
                approved_manifest.replace("android.permission.CAMERA", "android.permission.INTERNET"),
                approved_manifest.replace('BarcodeActivity" android:exported="false"', 'BarcodeActivity" android:exported="true"'),
            ):
                manifest.write_text(invalid_manifest)
                self.assertNotEqual(subprocess.run(command, capture_output=True).returncode, 0)
            manifest.write_text(approved_manifest)
            for invalid in (
                valid.replace("0x7f010000", "0x7f010001"),
                valid.replace("res/aB.xml", "res/nonexistent.xml"),
                valid + "      (v35) (file) res/aB.xml type=XML\n",
            ):
                table.write_text(invalid)
                self.assertNotEqual(subprocess.run(command, capture_output=True).returncode, 0)


if __name__ == "__main__":
    unittest.main()
