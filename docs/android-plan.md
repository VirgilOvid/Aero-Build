# Android app: what it would take

Draft, December 2026. Based on Aero 0.4.8 (`e1a5f30`).

**Update:** the app now has everything in phases 0 to 4, including the parts that this plan left for later: ANT+ over a USB stick, Zwift controllers and background rides. What's missing is testing on real hardware. See [mobile/README.md](../mobile/README.md). The plan below is unchanged.

## Summary

- **Recommended path:** host the existing React UI in a Capacitor app and port the local Python service to TypeScript, behind the existing `api(op, body)` call in `services.mjs`. Start with Bluetooth only: FTMS trainers, Cycling Power meters, heart rate straps, and speed and cadence sensors. Leave ANT+, Plex and HTPC, and Zwift Play for later.
- **Rough effort for a first useful version:** 6–10 weeks for one experienced developer, plus testing on real hardware. These are planning ranges, not a quote.
- **Biggest risks:** Android Bluetooth reliability with several sensors connected at once, and what happens to trainer control when the app leaves the screen.

## What carries over

| Layer | Files | Lines | On Android |
| --- | --- | ---: | --- |
| React UI | `App.jsx`, `Devices.jsx`, `WorkoutHUD.jsx`, `Ride.jsx`, charts, filters | ~7,700 | Reuse. Needs a tablet layout pass and a phone ride screen. |
| Workout and training logic | `builtin.mjs`, `search.mjs`, `planner.mjs`, `training.mjs`, `meters.mjs`, `filters.mjs`, `motion.mjs` | ~3,600 | Reuse as-is, including their `node --test` suites. |
| Hardware and recording service | `trainer.py`, `sensors.py`, `storage.py`, `catalog.py`, `coaching.py`, `aero.py`, `diagnostics.py` | ~2,400 | Port to TypeScript. This is most of the work. |
| ANT+ and controllers | `ant.py`, `inputs.py` | ~850 | Defer. |
| Desktop shell, Plex, HTPC, packaging | `desktop/*.ts`, `htpc.py`, `package_app.py`, `share.py` | ~2,600 | Not needed on a phone. |

Two seams in the code already make this practical:

1. **`api(op, body)` in `services.mjs`.** Everything the UI asks of hardware, recording and the network goes through one function and 16 operations: `scan`, `connect`, `route`, `control`, `status`, `record`, `fit`, `coach`, `athlete`, `wellness`, `upload`, `activities`, `library`, `import`, `import-files` and `connect-zwift`. On Android, `api()` can call a TypeScript service in the same process instead of the loopback HTTP server. The operation names and response shapes stay the same, so the screens don't change.
2. **`window.aero`.** Desktop features (24 methods in `desktop/preload.cts`) go through this bridge. Some calls guard against it missing, but about a dozen assume it exists. One example: `Ride.jsx:109` pauses Plex when a ride ends. The simplest fix is an Android shim that implements every method: real versions for profile, preferences, secrets and saving files, and do-nothing versions for displays, Plex and updates.

## Recommended architecture

- **Shell:** Capacitor 9 (`@capacitor/core` 9.2) hosting the Vite build.
- **Bluetooth:** `@capacitor-community/bluetooth-le` 9.x supports scanning, notifications, writes that wait for a response, and connection priority. It also has a Web Bluetooth implementation, so the same service code can run in desktop Chrome during development.
- **Service modules** that mirror the Python ones:
  - `trainer.ts`: FTMS control (ERG, grade, resistance), Cycling Power, heart rate and speed and cadence subscriptions, per-metric source routing, the 4-second heartbeat watchdog, and stop or release on pause or lost contact.
  - `sensors.ts`: packet parsers and PowerMatch.
  - `storage.ts`: recordings saved with `@capacitor/filesystem`, plus FIT export with `@garmin/fitsdk`, which includes an encoder.
  - `intervals.ts` and `coach.ts`: network calls through Capacitor's native HTTP, which avoids browser cross-origin limits. API keys go in Android Keystore-backed secure storage.
  - `catalog.ts`: ZWO parsing with `DOMParser`, and ZIP import with a small library such as fflate.
- **Keep the safety model as it is:** only Play starts control, a late heartbeat never reapplies resistance, and the watchdog releases the trainer.

## The hard parts

1. **Leaving the screen.** The workout clock (`Ride.jsx`, one heartbeat per second) and the control path run in JavaScript. If Android puts the app in the background or the screen turns off, WebView timers slow down and the 4-second watchdog stops the trainer. That fails safely, but it ends the ride. For version 1, keep the screen on and ride with the app in front. If background rides matter, move the workout clock, the control loop and recording into a native foreground service (`connectedDevice` type), and keep the WebView for display.
2. **Bluetooth reliability.** A trainer, up to three meters and a heart rate strap all at once is demanding on Android. Connection limits and GATT errors (status 133) vary by phone. Set up one GATT connection at a time, as the desktop app already does, and test on at least a Pixel, a Samsung and a budget phone.
3. **Two copies of the hardware logic.** Python on the desktop and TypeScript on Android will drift apart. To limit that, share JSON test cases for the parsers, source routing and PowerMatch, and run them in both test suites. Moving the desktop app to the TypeScript service too would remove the duplication, but that's a bigger decision.
4. **Layout.** The UI targets desktop and TV use, including gamepad navigation, with 73 fixed pixel sizes and few responsive breakpoints. Landscape tablets are the natural first target. Phones in portrait need their own ride screen.
5. **Permissions.** Android 12 and later need `BLUETOOTH_SCAN`, with the `neverForLocation` flag, and `BLUETOOTH_CONNECT`. Older versions need location permission to scan.
6. **ANT+.** Fewer phones have ANT radios now, and a USB ANT stick over OTG needs a native USB driver. Leave it for later: Bluetooth covers FTMS trainers and most power meters.
7. **Distribution.** It needs a Play Store listing, app signing and a privacy policy, because heart rate counts as health data. The GitHub-based in-app updater doesn't apply on Android.

## Phases and rough effort

| Phase | Scope | Estimate |
| --- | --- | --- |
| 0 | Capacitor shell, debug APK built in CI, `api()` switch, `window.aero` shim | 3–5 days |
| 1 | TypeScript service: scanning and connecting, FTMS ERG, grade and resistance, power, heart rate and cadence sensors, source routing, watchdog, PowerMatch, recording, FIT export and sharing, ported tests | 3–5 weeks |
| 2 | Tablet layout pass, phone ride screen, permission and pairing flow | 1–2 weeks |
| 3 | Intervals.icu, coach providers, library import | about 1 week |
| 4 (optional) | Native foreground service for background rides, Zwift Play, ANT+ | 2–4+ weeks |

Phases 0–3 add up to the 6–10 weeks above. Debugging Bluetooth on real phones is the main source of uncertainty.

## Alternatives considered

- **Run the Python service on the phone** (Chaquopy or python-for-android). Bleak's Android backend targets python-for-android, not Chaquopy, and openant needs libusb. You'd still write a native Bluetooth layer, on top of maintaining a Python build for Android. Not recommended.
- **A web app using Web Bluetooth in Chrome for Android.** Nothing to install, and quick to prototype, since the Bluetooth plugin's web version gives this for free. But each connection needs a device picker, it can't run in the background, and there's no Play Store presence. Good for a prototype, not for the product.
- **React Native, Flutter or a native Kotlin UI.** Each of these throws away about 11,000 lines of working UI and logic. Only worth it if a fully native feel is a hard requirement.

## Suggested first step

A spike of 3–5 days: a Capacitor shell plus TypeScript FTMS, power and heart rate support, ERG control and the PowerMatch port, tested on one phone with one trainer and one meter. Record a Trainer Check 15 ride. That tests the Bluetooth plugin, running several connections at once and control-loop delay before you commit to the rest.
