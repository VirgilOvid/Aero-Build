#!/bin/bash
# User-local installation. Leave other apps and existing ride data intact.
set -euo pipefail
cd "$(dirname "$0")"
test -x Aero && test -f resources/app/icon.png || { echo "Run this script inside the extracted Aero directory"; exit 1; }
share="${XDG_DATA_HOME:-$HOME/.local/share}"
bin="$HOME/.local/bin"
dest="$share/aero-desktop"
mkdir -p "$dest" "$bin" "$share/applications"
build=$(mktemp -d "$dest/version-XXXXXXXX")
cp -a . "$build/"
if test -f "$bin/aero-trainer" && ! test -L "$bin/aero-trainer" && ! test -e "$dest/previous-launcher"; then
  cp -p "$bin/aero-trainer" "$dest/previous-launcher"
fi
if test -f "$share/applications/aero-trainer.desktop" && ! test -e "$dest/previous.desktop"; then
  cp -p "$share/applications/aero-trainer.desktop" "$dest/previous.desktop"
fi
ln -sfn "$build" "$dest/current"
ln -sfn "$dest/current/Aero" "$bin/aero-trainer"
cat > "$share/applications/aero-trainer.desktop" <<DESKTOP
[Desktop Entry]
Type=Application
Name=Aero Trainer
Comment=Indoor training, smart trainers and dual-screen Plex
Exec="$bin/aero-trainer"
Icon=$dest/current/resources/app/icon.png
Terminal=false
Categories=Utility;Sports;
Keywords=Cycling;Bike;Training;ERG;Plex;
StartupWMClass=aero-trainer
DESKTOP
printf 'Installed Aero Trainer in %s\n' "$build"
