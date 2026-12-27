# Aero for Android

Aero as an Android app. It runs the React UI in a Capacitor app, with a TypeScript port of the Python hardware service. See [docs/android-plan.md](../docs/android-plan.md) for the plan this follows, and [docs/android-release.md](../docs/android-release.md) for signing and releases.

The iPhone app has the same page and service. [Its native parts](#the-iphone-app) are its own.

**No version has been ridden with real sensors yet.** The tests use a virtual trainer and heart rate strap. Start with the [hardware test plan](#hardware-test-plan).

## What works

- **Bluetooth sensors:** an FTMS trainer, up to three power meters, a heart rate strap, and speed and cadence sensors. A scan runs until you stop it, for up to two minutes. Aero remembers your sensors and reconnects each one when it wakes.
- **Bluetooth help:** if access or Bluetooth is off, the app says so and offers a button to fix it.
- **ANT+** through a USB stick (ANTUSB2 or ANTUSB-m) on a USB OTG adapter: FE-C trainers, power meters, heart rate, speed and cadence, with the same control and safety rules as Bluetooth. A stick carries up to 7 sensors. If you pull it out during a ride, the ride pauses, but the trainer keeps its last target because nothing can reach it. Phones with a built-in ANT radio still need a stick.
- **Controllers:** Zwift Play, Ride and Click, and Bluetooth gamepads.
- **Per-metric source routing**, exactly as on the desktop.
- **Trainer modes:** ERG, PowerMatch, grade, resistance and Free ride.
- **The same safety rules as the desktop:** only Play starts control, a late heartbeat never reapplies resistance, and a 4-second watchdog releases the trainer.
- **PowerMatch,** as on the desktop: the three response profiles, time-aligned power, and a learned correction that lasts for one ride with the same trainer and meter. After steady efforts at two targets it also tells a fixed watt difference from a percentage.
- **Ride recordings,** stored in the app's database. The first builds kept them in `localStorage`, which filled up during the second hour-long ride. Those rides move over at the first start.
- **Setup on first start:** asks whether you use Intervals.icu and an AI coach, and helps you connect them. What you turn off stays out of every screen, until you turn it on in Settings.
- **Workout library:** the 255 workouts of `focused.mjs` come with the app, and so does the large catalog with about 3,500 workouts, in `workouts/library.dat`. **Settings → Workout catalog** chooses one. **Import files**, under **Filters**, opens the Android file picker. It reads files exactly as the desktop does.
- **How you feel:** the app asks before each ride. If you're tired, it offers the same workout with less power, or an easier one.
- **Intervals.icu:** profile, wellness and activity import, and ride upload. As on the desktop, finished rides upload by themselves unless you turn off **Upload rides** in Settings.
- **Portrait and landscape,** on phones and tablets. Portrait has a bottom bar, landscape a side rail, and the ride screen has a layout for each. Turning the phone never restarts a ride.
- **Back** closes the open sheet or dialog, then returns to the previous screen. During a ride it pauses, releases the trainer and opens Quick settings, so it can't end a ride or leave the app by accident.
- **While riding,** the screen stays on and the system bars hide. Swipe from an edge to see them.
- **Behind other apps** a ride goes on, with a notification. If the ride screen freezes, a native guard releases the trainer after 8 seconds of silence.
- **Export and share:** FIT, TCX and CSV files, through the share sheet or to a folder you choose.
- **Backup and restore** in Settings: one compressed file, without API keys. A restore adds only the rides and workouts this phone doesn't have. Google cloud backup is off. Phone-to-phone transfer is on.
- **Aero account:** optional. Your rides, plan, profile, imported workouts and the Intervals.icu login on every phone and computer that is signed in. See [Account sync](../docs/account-sync.md).
- **Sync with your computer:** rides and imported workouts, both ways, over your home network. In Aero on the computer, turn on **Phone sync** in Settings and choose **Pair a phone**. On the phone, open **Computer** in Settings. After that, **Sync now** copies what the other side misses, and removes what you deleted on either side.
- **Coach providers:** Gemini, OpenAI, Anthropic, Ollama and OpenAI-compatible servers, with the same requests and checks as the desktop. A server needs https with a publicly trusted certificate. Plain http works only for a server on the phone itself. Android 17 asks for Nearby devices before the app can reach a server on your home network.
- **Saved API keys,** encrypted with a key in the Android Keystore and left out of backups.

## Not yet

- **Plex** and the second screen. The app has no use for them on a phone.
- **Sync of plans, favorites and the profile.** These stay on each device. Uninstalling the app deletes them, so make a backup first.
- **With the screen off,** Android pauses the scan. A sensor that dropped out returns once the screen is on again.
- **An unfinished ride** isn't part of a backup.

## The iPhone app

`ios/App/App` has the counterparts of the Java classes. [docs/iphone.md](../docs/iphone.md) has the installation, what differs, and a test plan for the first ride.

| File | Role |
| --- | --- |
| `DevicePlugin.swift` | The screen during a ride, touch feedback, Bluetooth access, and what happens when the rider leaves. |
| `RideGuard.swift`, `TrainerRelease.swift` | The guard. It also releases the trainer when the rider leaves Aero and the page doesn't do it within 2 seconds. |
| `KeyVaultPlugin.swift`, `FilesPlugin.swift`, `LanPlugin.swift` | Keys in the Keychain, files, and sync with a computer. |
| `AeroViewController.swift` | The page, with the launch screen over it until it's ready. |
| `../../packaging/iphone_source.py` | The list of versions for SideStore and AltStore. |

`Capacitor.getPlatform()` is `ios` there. In the UI, `android` in `platform.mjs` means the build for phones, and `iphone` is for what an iPhone can't do.

## How it fits together

| File | Role |
| --- | --- |
| `install.ts` | Entry for `vite build --mode mobile`. Installs the in-app service before the UI starts. |
| `service.ts` | The same operations and response shapes as `aero.py`, so `api()` in `services.mjs` works unchanged. |
| `trainer.ts` | Port of `trainer.py`: routing, setup, reconnects, control and watchdog. |
| `finder.ts` | The live scan and the remembered sensors. |
| `pairing.ts`, `../Pairing.jsx` | Permission and Bluetooth help. |
| `ant.ts`, `ant-stick.ts`, `ant-data.ts`, `manufacturers.ts` | Ports of `ant.py` and the parts of openant it uses. |
| `calibration.ts` | Spin down of a trainer and zero offset of a power meter, as in `calibration.py`. |
| `ant-usb.ts`, `AntUsbPlugin.java`, `AntStick.java` | The USB port for an ANT+ stick. |
| `inputs.ts`, `pads.ts`, `gamepads.ts` | Zwift controllers and gamepads, from `inputs.py`, and what their buttons do. |
| `RideService.java`, `RideGuard.java` | The ride notification, the clock behind other apps, and the guard that releases the trainer. |
| `TrainerRelease.java`, `AntRelease.java` | How the guard reaches the trainer over Bluetooth and ANT+. |
| `powermatch.ts`, `protocol.ts` | Ports of `sensors.py` and the packet parsers. |
| `capacitor-radio.ts` | Bluetooth through `@capacitor-community/bluetooth-le`. |
| `intervals.ts` | Intervals.icu requests, from `aero.py`, through Capacitor's native HTTP client. |
| `coach.ts` | Port of `coaching.py`, through the same client. |
| `LocalNetworkPlugin.java` | Asks for access to a coach server on the home network (Android 17). |
| `network_security_config.xml` | Allows plain http only to the phone itself (in `android/app/src/main/res/xml`). |
| `KeyVault.java`, `KeyVaultPlugin.java` | Encrypted storage for API keys (in `android/app/src/main`). |
| `bridge.ts` | Android stand-in for the desktop's `window.aero`. |
| `DevicePlugin.java` | Splash screen, system bars, keeping the screen on, and touch feedback. |
| `../platform.mjs`, `../back.mjs` | Whether this is the Android build, and who handles the Back button. |
| `../AndroidShell.jsx` | App bar, navigation bar and rail, and sheets. |
| `../MobileRide.jsx` | The ride screen. `WorkoutHUD.jsx` still holds all ride state. |
| `../MobileToday.jsx`, `../MobileLibrary.jsx`, `../MobileCalendar.jsx`, `../MobileDevices.jsx`, `../MobileProfile.jsx`, `../MobileSettings.jsx` | The other screens. The desktop’s versions start with `Desk`, such as `DeskToday.jsx`. Both share `PlanPage.jsx`. |
| `../MobileDialogs.jsx` | Sheets for scheduling, finished rides and unfinished rides. |
| `../Menu.jsx` | Rows for the screens above: a short label, the control beside it, and at most a few words below. |
| `store.ts` | The on-device database (IndexedDB). A write saves every change or none. |
| `records.ts` | Ride recordings, and the move out of `localStorage`. |
| `catalog.ts` | Port of `catalog.py`: ZWO, ERG and MRC files. |
| `fit.ts` | FIT export, as `fit_bytes()` in `storage.py`. |
| `files.ts`, `FilesPlugin.java`, `../Files.jsx` | Sharing files and saving them to a folder. |
| `backup.ts` | Backup and restore. |
| `sync.ts`, `LanPlugin.java`, `../PhoneSync.jsx`, `../sync.py` | Sync: the phone's side, its requests to the one paired computer, the screens of both, and the computer's side. |
| `account.ts`, `../account.mjs`, `../Account.jsx` | The Aero account: its requests and key, when it syncs, and its screens. |
| `gzip.ts`, `../shared/checks.ts` | Compressed recordings, and what a backup, a computer or an account may bring in. |
| `async.ts`, `errors.ts`, `pymath.ts` | Shared helpers. |

The desktop build doesn't include any of this. `main.tsx` loads `install.ts` only in mobile mode, and Vite drops the Android branches of shared screens. Both orientations use one set of elements, placed by the media queries in the Android section of `styles.css`.

## Tests

- `npm test` runs `tests/mobile-*.test.mjs`. They replay `tests/vectors/*.json`, which hold outputs of the Python `PowerMatch`, `PowerBuffer`, packet parsers, workout file parsers, FIT export, coach requests and replies, ANT+ messages, Zwift controllers and heart rate handling, plus three whole PowerMatch rides through the Python `Trainer`. They also repeat the Python control and routing tests against fake Bluetooth links and a fake ANT+ stick.
- `python -m unittest discover -s tests` fails if the vectors fall out of date with the Python code. Regenerate them with `python tests/test_vectors.py`. `tests/test_sync.py` runs `sync.ts` in Node against the real `sync.py`.
- `npm run check:mobile` type-checks this folder. `tests/names.test.mjs` finds undefined names in the screens.
- `cd android && ./gradlew :app:connectedDebugAndroidTest` tests key storage, ride storage, the library download, the file picker, sharing, backup and restore, a coach server on the phone, plugging in an ANT+ stick, both orientations and the Back button on a connected phone or emulator. It needs internet access, and it deletes any keys saved in the app. CI runs it on an emulator and attaches screenshots to the run.
- `tests/virtual_trainer.py` is a Bluetooth trainer and heart rate strap for the emulator. With it, CI also rides a workout, freezes the app to see the trainer released, and checks that sensors return after a restart without a tap.
- `tests/account-server.mjs` is an account server. With it, CI creates an account in the app, copies a ride both ways and deletes the account.
- `tests/sync_server.py` is a computer to sync with. With it, CI pairs, syncs both ways, and checks that the app refuses a computer with another certificate.

`CapacitorHttp` is enabled in `capacitor.config.json`, so `fetch` streams through Android's own HTTP client. GitHub's archive server doesn't allow requests from a web page.

Capacitor's logging is off (`loggingBehavior` in `capacitor.config.json`), because it prints request headers, API keys included.

## Build

**From CI:** the Android app workflow (`.github/workflows/android.yml`) builds `Aero-Android.apk` for every release of `VirgilOvid/Aero-Build`, for pull requests to `main`, and for pushes to `main` and `claude/android-*` branches. Between releases, download `Aero-android` from the run's artifacts; artifacts are kept for 90 days. The run's Inspect APK step prints the package, SDK levels, permissions and bundled web files, and fails if the web app or the Bluetooth plugin is missing. On a fork, enable workflows first, under the Actions tab.

**Locally:** you need Node 24, JDK 21 and the Android SDK, for example from Android Studio.

```sh
npm ci
npm run android:sync          # build the UI in mobile mode and copy it into android/
cd android && ./gradlew assembleRelease
# APK: android/app/build/outputs/apk/release/app-release.apk
```

To install, run `adb install -r app-release.apk`, or copy the file to the phone and allow installs from that source.

## Hardware test plan

Use one phone, one trainer and one power meter. Record:
- phone model and Android version
- trainer and meter models and firmware
- the time from scan to first live reading
- any failures

1. **Scan and assign.** Open **Devices**, scan, and connect the trainer, meter and heart rate strap. Check that the live readings and source names are right. Close and reopen the app, wake each sensor, and check that all return without a tap.
2. **ERG.** Ride Trainer Check 15 in ERG with trainer power. Does each change settle, and does pause release the trainer?
3. **Meter power.** Repeat with the meter selected for power, then with PowerMatch. Compare with the desktop's A/B/C runs in [docs/sensor-tests.md](../docs/sensor-tests.md).
4. **Calibrate.** Pause, then try **Spin down** on the trainer and **Calibrate** on the meter. Compare the zero offset with the maker's app.
5. **Reconnect.** Turn the meter off for 10 seconds mid-ride, then back on. The ride should pause, and the meter should reconnect.
6. **Leave the app.** Switch to another app for five minutes, then turn the screen off for five more. The intervals should go on both times, and the recording should have no gap.
7. **Recording.** Check that the ride appears in the ride history. Share the FIT file to Garmin Connect or Strava.
8. **Backup.** Back up, and restore on a second phone.
9. **Sync.** Pair with your computer over Wi-Fi and sync. Check that each side shows the other's rides.
10. **Controllers.** Connect a Zwift controller and a gamepad. Try the menus and a ride.
11. **ANT+,** if you have a stick:
    - Open **Devices** without the stick, then plug it in and allow access.
    - Scan, and connect a trainer, power meter and strap.
    - Try ERG, grade, resistance, PowerMatch, spin down and calibration.
    - Pull the stick out at low power. The ride should pause. Plug it back in, and check that the sensors return.
    - Plug it in during a Bluetooth ride. The ride should go on.
    - Let the sensors sleep, then wake them.
    - Ride for an hour.
