// True in the build for phones only, so on an iPhone too. The bundler replaces the mode
// with a fixed text, and the desktop build drops everything behind this flag.
export const android = import.meta.env?.MODE === "mobile";
/** An iPhone or iPad. It has no ANT+ and no small window, and pauses a ride behind other apps. */
export const iphone = android && !!globalThis.webkit?.messageHandlers?.bridge; // as Capacitor does

/** A short vibration. "confirm" marks something finished. */
export function haptic(kind = "tap") {
  if (android) window.aero.haptic(kind).catch(() => {});
}
