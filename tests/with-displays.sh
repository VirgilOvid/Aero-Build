#!/usr/bin/env bash
# Run an Electron test under a private two-output compositor, including XWayland
# for the optional native TV client. Never use the caller's display sockets.
set -euo pipefail
if [ "$#" -eq 0 ]; then
  echo "Usage: tests/with-displays.sh node tests/desktop.mjs" >&2
  exit 2
fi
unset DISPLAY WAYLAND_DISPLAY SWAYSOCK HYPRLAND_INSTANCE_SIGNATURE
run=$(mktemp -d)
cat >"$run/sway.conf" <<EOF
xwayland force
output HEADLESS-1 mode 1366x768 pos 0 0
output HEADLESS-2 mode ${AERO_TEST_TV_MODE:-1920x1080} pos 1366 0
default_border none
default_floating_border none
for_window [class=".*"] floating enable
for_window [app_id=".*"] floating enable
exec sh -c 'printf "%s\\n" "\$DISPLAY" "\$WAYLAND_DISPLAY" "\$SWAYSOCK" > "$run/sockets"'
EOF
WLR_BACKENDS=headless WLR_HEADLESS_OUTPUTS=2 WLR_RENDERER=pixman \
  WLR_LIBINPUT_NO_DEVICES=1 sway -c "$run/sway.conf" >"$run/sway.log" 2>&1 &
compositor=$!
cleanup() {
  kill "$compositor" 2>/dev/null || true
  wait "$compositor" || true
  rm -f "$run/sockets" "$run/sway.conf" "$run/sway.log"
  rmdir "$run"
}
trap cleanup EXIT
for _ in {1..100}; do
  if test -s "$run/sockets"; then break; fi
  sleep .05
done
if ! test -s "$run/sockets"; then cat "$run/sway.log" >&2; exit 1; fi
mapfile -t sockets < "$run/sockets"
export DISPLAY="${sockets[0]}" WAYLAND_DISPLAY="${sockets[1]}" SWAYSOCK="${sockets[2]}"
test -S "$SWAYSOCK"
export XDG_SESSION_TYPE=wayland XDG_CURRENT_DESKTOP=sway GDK_SCALE=1
export AERO_TEST_COMPOSITOR="$compositor"
"$@"
