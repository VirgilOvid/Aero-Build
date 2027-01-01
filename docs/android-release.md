# Releasing the Android app

The Android app comes from one repository, `VirgilOvid/Aero-Build`. There, a release builds `Aero-Android.apk`, tests it on an emulator and adds it next to the files for computers. Releases of other repositories have only the files for computers. When the Android part fails, a merged version isn't released, and the draft of a tag comes without the app. Fix the cause, then select **Re-run failed jobs** in that run.

## In-app updates for GitHub installs

Install the first updater-enabled APK manually over the existing signed app. Leave the previous installation in place. Back up rides first. Open **Settings → App updates**. The default checks GitHub for stable releases at startup. **Test versions** are off. **Only on Wi-Fi** applies to the APK download. A manual check works even with automatic checks turned off.

A new version appears on Today and in Settings. Review the release notes and choose Download update, then Install update. Android may ask you to allow installations from Aero. Return to Aero and tap Install again after granting permission. The system installer handles the final confirmation. Updates are blocked while a ride is in progress or waiting to be saved. A ride starting during a download cancels the transfer. A cancelled installation can be retried.

The app reads the latest 100 GitHub releases. Publish tags as vX.Y.Z or vX.Y.Z-build.N and mark testing builds as prereleases. GitHub supplies the APK size and SHA-256 digest. A missing APK or digest makes the release ineligible. The native plugin verifies size, digest, package, version name, signer and increasing Android version code. Each new test build needs a newer commit minute, since CI derives the version code from that timestamp. Retagging an identical commit cannot produce an installable upgrade.

Before release, exercise a signed upgrade on a device with two successive versions. Verify that declining installation preserves existing rides and retrying succeeds. Check that **Test versions** and **Only on Wi-Fi** stay as set. Confirm Bluetooth pairing, ride history and preferences after restarting. The GitHub self-updater and its install permission must be removed for a future Play-distributed build.

## A stable signing key

Android installs an update only if it's signed with the same key as the installed app. Without a saved key, every CI build signs with a new one. Then you have to uninstall Aero first, and that deletes your rides, workouts, settings and API keys.

Aero has one key, and only `VirgilOvid/Aero-Build` needs it in its secrets. The Android part of a release fails when the secrets are missing, or when the key doesn't match `android/signer.sha256`. Other builds use a throwaway key when there are no secrets.

The key was made once, on a computer of our own. To add it again, run only the last two commands in the folder with `aero.jks`. It needs Java's `keytool` and the GitHub CLI.

```sh
keytool -genkeypair -keystore aero.jks -alias aero -keyalg RSA -keysize 4096 -validity 10000 -dname CN=Aero
base64 -w0 aero.jks | gh secret set AERO_KEYSTORE --repo VirgilOvid/Aero-Build
gh secret set AERO_KEYSTORE_PASSWORD --repo VirgilOvid/Aero-Build
```

On macOS, use `base64 -i aero.jks`. `keytool` and the last command both ask for the password. Use the same one.

- **Keep `aero.jks` and its password somewhere safe.** If you lose them, everyone has to uninstall to get the next version. Never commit them.
- The first build with the new key still needs one uninstall. **Back up your rides first.**
- Anyone who can push to the repository with the key can sign an Aero update.
- GitHub doesn't give secrets to pull requests from forks. Those builds use a throwaway key.
- To publish your own version of Aero, make your own key, put its SHA-256 digest in `android/signer.sha256`, and change the repository's name in `.github/workflows/build.yml`.

To check that it works, compare the SHA-256 digest that **Inspect APK** prints in two CI runs. It should be the same.

`versionName` comes from `package.json`, and `versionCode` is the time of the commit in minutes, so it goes up in every repository and workflow.

## Google Play

The app isn't ready for the Play Store. It would need:

- **An app bundle.** CI builds an APK, and new apps in the Play Store need an `.aab`.
- **A Play Console account,** and closed testing if it's a new personal account.
- **Declarations:** the `connectedDevice` foreground service (rides continue behind other apps), health data (heart rate), and the data safety form.
- **A page to delete an account** without the app. The [privacy policy](../server/pages/privacy.md) is there, at `/privacy` of the account server.
- **Rides on real hardware.** Start with the test plan in [mobile/README.md](../mobile/README.md).
