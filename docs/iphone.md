# Aero on an iPhone or iPad

Aero isn't in the App Store. You install it with a free Apple Account and a helper app on a computer. This is called sideloading. It needs iOS or iPadOS 16.4 or newer.

**Nobody has ridden with it on a real iPhone yet.** The tests run in a simulator without Bluetooth. Start with the [first ride](#first-ride) below.

## Which helper

Apple lets a free account sign an app for 7 days. The helper renews it before then.

| | Sideloadly | SideStore |
| --- | --- | --- |
| Computer | Windows or Mac | Windows, Mac or Linux, only once |
| Renewing | The computer does it, when the iPhone is on the same Wi-Fi or on a cable | The iPhone does it, with a small VPN app on |
| New versions of Aero | You install the new file | SideStore finds them |

Sideloadly is the quicker start. Neither belongs to Aero or to Apple. Both sign in to Apple with your account, so use a second Apple Account if you don't want to enter your main one.

## Sideloadly

1. On the computer, install [Sideloadly](https://sideloadly.io). On Windows, also install iTunes and iCloud from Apple's website, not from the Microsoft Store. Sideloadly's page has the links.
2. Get `Aero-iPhone.ipa` from [Aero's releases](https://github.com/VirgilOvid/Aero-Build/releases).
3. Connect the iPhone with a cable, unlock it and tap **Trust**.
4. Drag the file into Sideloadly, enter your Apple Account and select **Start**.
5. On the iPhone, open **Settings → General → VPN & Device Management**, tap your account and then **Trust**.
6. Open **Settings → Privacy & Security → Developer Mode**, turn it on and restart the iPhone.

Leave Sideloadly's automatic refresh on. To renew without a cable, turn on Wi-Fi sync for the iPhone in Finder or iTunes.

## SideStore

1. Follow [SideStore's own guide](https://docs.sidestore.io) once, with a computer.
2. In SideStore, open **Sources**, add this address and install Aero from there:

   ```
   https://github.com/VirgilOvid/Aero-Build/releases/latest/download/Aero-iPhone.json
   ```

AltStore reads the same address.

## Updates and limits

- **Install a new version over the old one,** with the same Apple Account. Your rides stay. Deleting Aero deletes them, so make a backup in **Settings** first, or use an Aero account.
- **After 7 days without renewing,** Aero doesn't open. Install it again the same way. Your rides are still there.
- **A free account** runs three such apps at a time. A paid developer account signs for a year.

## Different from Android

- **Leaving Aero pauses the ride and releases the trainer.** iOS stops the app behind other apps and when the screen locks. Press Play to go on. There is no small window over other apps.
- **No ANT+.** Sensors and the trainer need Bluetooth. Most have both.
- **No Health Connect.** Rides from other apps come in as files or from Intervals.icu.
- **The countdown beeps** follow the iPhone's silent switch.

## First ride

Please try this before you rely on it, and report what happens.

1. In **Devices**, allow Bluetooth, scan, and connect the trainer and sensors.
2. Start an easy workout in ERG. The resistance should follow the target.
3. Pause. The resistance should go off within a few seconds.
4. Press Play, then swipe up to leave Aero. The resistance should go off, and a message should say **Ride paused**. Return: the ride waits for Play.
5. Do the same with the side button, which locks the screen.
6. Press Play, then close Aero from the app switcher. The resistance should go off.

If the resistance stays on, stop pedaling and unplug the trainer.

## Build it yourself

GitHub builds the app on a Mac in the [iPhone app](../.github/workflows/ios.yml) workflow. On your own Mac with Xcode and Node 24:

```sh
npm ci
npm run ios:sync
open ios/App/App.xcodeproj
```
