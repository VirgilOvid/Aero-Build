import plistlib
import runpy
import tempfile
import unittest
import zipfile
from pathlib import Path

ROOT = Path(__file__).parent.parent
# By its path: PyInstaller brings another package with the name "packaging".
script = runpy.run_path(str(ROOT / "packaging/iphone_source.py"))
ICON, source = script["ICON"], script["source"]


class IphoneSource(unittest.TestCase):
    def test_describes_the_app_in_the_file(self):
        info = plistlib.loads((ROOT / "ios/App/App/Info.plist").read_bytes())
        info |= {
            "CFBundleIdentifier": "app.aero.trainer",
            "CFBundleShortVersionString": "1.2.3",
            "CFBundleVersion": "29000000",
            "MinimumOSVersion": "16.4",
        }
        with tempfile.TemporaryDirectory() as folder:
            ipa = Path(folder) / "Aero-iPhone.ipa"
            with zipfile.ZipFile(ipa, "w") as app:
                app.writestr("Payload/App.app/Info.plist", plistlib.dumps(info, fmt=plistlib.FMT_BINARY))
            app = source(ipa, "v1.2.3-build.2", "someone/Aero")["apps"][0]
            version = app["versions"][0]
            self.assertEqual(version["size"], ipa.stat().st_size)
        self.assertEqual(app["bundleIdentifier"], "app.aero.trainer")
        self.assertEqual((version["version"], version["buildVersion"], version["minOSVersion"]), ("1.2.3", "29000000", "16.4"))
        self.assertEqual(version["downloadURL"], "https://github.com/someone/Aero/releases/download/v1.2.3-build.2/Aero-iPhone.ipa")
        self.assertEqual(
            set(app["appPermissions"]["privacy"]), {"NSBluetoothAlwaysUsageDescription", "NSLocalNetworkUsageDescription"}
        )
        self.assertTrue((ROOT / ICON).exists())


if __name__ == "__main__":
    unittest.main()
