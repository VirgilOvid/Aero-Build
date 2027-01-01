"""Writes the list that AltStore and SideStore read to find Aero's newest version.

python packaging/iphone_source.py Aero-iPhone.ipa v0.4.17 owner/repository > Aero-iPhone.json
"""

import json
import plistlib
import sys
import zipfile
from datetime import datetime, timezone
from pathlib import Path

ICON = "ios/App/App/Assets.xcassets/AppIcon.appiconset/icon.png"


def source(ipa, tag, repository):
    with zipfile.ZipFile(ipa) as app:
        info = plistlib.loads(app.read("Payload/App.app/Info.plist"))
    icon = f"https://raw.githubusercontent.com/{repository}/{tag}/{ICON}"
    site = f"https://github.com/{repository}"
    return {
        "name": "Aero",
        "subtitle": "Indoor cycling",
        "iconURL": icon,
        "website": site,
        "tintColor": "#0B3D91",
        "apps": [
            {
                "name": "Aero",
                "bundleIdentifier": info["CFBundleIdentifier"],
                "developerName": repository.split("/")[0],
                "subtitle": "Indoor cycling",
                "localizedDescription": "Structured rides with a Bluetooth smart trainer.",
                "iconURL": icon,
                "tintColor": "#0B3D91",
                "category": "sports",
                "versions": [
                    {
                        "version": info["CFBundleShortVersionString"],
                        "buildVersion": info["CFBundleVersion"],
                        "date": datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
                        "localizedDescription": f"{site}/releases/tag/{tag}",
                        "downloadURL": f"{site}/releases/download/{tag}/{Path(ipa).name}",
                        "size": Path(ipa).stat().st_size,
                        "minOSVersion": info["MinimumOSVersion"],
                    }
                ],
                # AltStore refuses an app that asks for more than its list says.
                "appPermissions": {
                    "entitlements": [],
                    "privacy": {k: v for k, v in info.items() if k.endswith("UsageDescription")},
                },
            }
        ],
        "news": [],
    }


if __name__ == "__main__":
    print(json.dumps(source(*sys.argv[1:]), indent=2))
