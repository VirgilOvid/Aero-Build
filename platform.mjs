// True in the Android build only. The bundler replaces the mode with a fixed
// text, so the desktop build drops everything behind this flag.
export const android = import.meta.env?.MODE === "mobile";

/** A short vibration. "confirm" marks something finished. */
export function haptic(kind = "tap") {
  if (android) window.aero.haptic(kind).catch(() => {});
}
