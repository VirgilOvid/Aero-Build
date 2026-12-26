# Releasing the Android app

The Android app comes from one repository, `VirgilOvid/Aero-Build`. There, a version tag builds `Aero-Android.apk`, tests it on an emulator and adds it to the release, next to the files for computers. Releases of other repositories have only the files for computers. When the Android part fails, the release goes out without it. Fix the cause, then select **Re-run failed jobs** in that run to add the app.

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
- **A privacy policy** at a public address.
- **Rides on real hardware.** Start with the test plan in [mobile/README.md](../mobile/README.md).
