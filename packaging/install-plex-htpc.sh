#!/bin/bash
# Optional, per-user Plex HTPC installation. The player is downloaded directly
# from the vendor's Snap distribution, never copied into Aero releases.
# Source and checksum: github.com/flathub/tv.plex.PlexHTPC (revision 73).
set -euo pipefail
test "$(uname -sm)" = "Linux x86_64" || { echo "Plex HTPC requires Linux x86_64"; exit 1; }
dest="${XDG_DATA_HOME:-$HOME/.local/share}/aero-desktop"
mkdir -p "$dest"
if [[ -e $dest/plex-htpc ]]; then
  echo "Plex HTPC already exists at $dest/plex-htpc. Leaving it unchanged."
  exit 0
fi
work=$(mktemp -d "$dest/plex-setup-XXXXXXXX")
trap 'rm -rf -- "$work"' EXIT
download() {
  local file=$1 url=$2 digest=$3
  if [[ -n ${AERO_PLEX_ARCHIVES:-} && -f ${AERO_PLEX_ARCHIVES}/$file ]]; then
    cp -- "$AERO_PLEX_ARCHIVES/$file" "$work/$file"
  else
    curl --proto '=https' --proto-redir '=https' --retry 2 -fLSs "$url" -o "$work/$file"
  fi
  (cd "$work" && printf '%s  %s\n' "$digest" "$file" | sha256sum -c -)
}
archive="https://stable-mirror.omarchy.org/extra/os/x86_64"
unsquash=$(command -v unsquashfs || true)
if [[ -z $unsquash ]]; then
  if [[ ! -f /etc/arch-release ]]; then
    echo "Install squashfs-tools for your distribution, then retry."
    exit 1
  fi
  download squash.pkg "$archive/squashfs-tools-4.7.5-1-x86_64.pkg.tar.zst" ebb145471e5a1c47b5bc49bbc21f83c6ab6ee61940ab5aeb5fea51d936407c9b
  tar --zstd -xf "$work/squash.pkg" -C "$work" usr/bin/unsquashfs
  unsquash="$work/usr/bin/unsquashfs"
fi
echo "Preparing the official Plex HTPC 1.71.1 client…"
download plex.snap "https://api.snapcraft.io/api/v1/snaps/download/81OP06hEXlwmMrpMAhe5hyLy5bQ9q6Kz_73.snap" e94d19e92fc2a51f01714874d0af9cc7decc8314cd7db35b69cddb1ff9727660
player="$work/plex"
"$unsquash" -no-progress -d "$player" "$work/plex.snap" Plex.sh bin lib plugins qml resources data-dir usr/lib/x86_64-linux-gnu/libwebp.so.6.0.2
install -m644 "$player/usr/lib/x86_64-linux-gnu/libwebp.so.6.0.2" "$player/lib/libwebp.so.6"
# Use the host's graphics drivers instead of the snap's older display stack.
mkdir "$work/excluded"
for lib in "$player/lib"/{libEGL.so.1,libdrm*.so*,libpciaccess.so*,libva*.so*,dri}; do
  if [[ -e "$lib" ]]; then mv -- "$lib" "$work/excluded/"; fi
done
if [[ -f /etc/arch-release && ! -e /usr/lib/libxml2.so.2 ]]; then
  download xml.pkg "$archive/libxml2-legacy-2.13.9-2-x86_64.pkg.tar.zst" aac28a52e81422935e3bfa44044030640c5d525ad8f65a9672a3ab7139974652
  tar --zstd -xf "$work/xml.pkg" -C "$work" usr/lib/libxml2.so.2 usr/lib/libxml2.so.2.13.9
  cp -a "$work/usr/lib"/libxml2.so.2* "$player/lib/"
fi
test -x "$player/bin/Plex"
missing=$(LD_LIBRARY_PATH="$player/lib:$player" ldd "$player/bin/Plex" | grep "not found" || true)
if [[ -n $missing ]]; then
  printf 'Missing Plex runtime dependencies\n%s\n' "$missing" >&2
  exit 1
fi
mv -T -- "$player" "$dest/plex-htpc"
echo "Installed Plex HTPC in $dest/plex-htpc. Select it in Aero under Profile and settings, Screens and Plex."
