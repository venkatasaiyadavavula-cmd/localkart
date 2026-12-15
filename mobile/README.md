# LocalKart Kadapa — Android shell

This Capacitor 8.7.1 shell loads `https://localkart.store` in Android System WebView. It is **not** a TWA and does not launch or depend on the Chrome app. The API is `https://api.localkart.store`. The `www` directory is only a placeholder for Capacitor; the website and its first-open logo animation remain in the existing frontend and are not modified here.

- Application ID: `store.localkart.twa` (preserved for Play updates)
- Version: `1.0.5` / version code `6`
- Android: minimum 24, target/compile 36
- Native features: media file picker and camera capture, `navigator.geolocation`, hardware Back, external links, white system bars, and a plain-white native splash

## Local build

Prerequisites: Node 22+, JDK 21, Android SDK Platform 36 and Build Tools 36.0.0. Set `ANDROID_HOME`/`ANDROID_SDK_ROOT` to your SDK, or configure it in Android Studio.

```bash
cd mobile
npm ci
npm test
npm run sync
npm run android:test       # Gradle testDebugUnitTest
npm run android:debug      # creates app-debug.apk
npm run open               # optional: open the native project in Android Studio
```

The debug APK is `mobile/android/app/build/outputs/apk/debug/app-debug.apk`. The native unit tests cover the URL allowlist, external links, WhatsApp deep links, Back/root behavior, geolocation origins, queued prompts and approximate permission, and camera result safety. The Node tests check the configuration, manifest, workflow, splash and icon resources.

For a **signed** local release, use the existing Play upload keystore and provide these variables in your shell (do not add them to a tracked file):

```bash
export ANDROID_KEYSTORE_PATH=/secure/path/upload-keystore.jks
# Set ANDROID_KEYSTORE_PASSWORD, ANDROID_KEY_ALIAS and ANDROID_KEY_PASSWORD securely.
npm run android:release
```

Outputs: `mobile/android/app/build/outputs/bundle/release/app-release.aab` and `mobile/android/app/build/outputs/apk/release/app-release.apk`. Release tasks fail if signing credentials are absent; debug builds do not require them.

## GitHub manual signing workflow

The **Android Build** workflow is new and runs only via **Actions → Android Build → Run workflow**. GitHub lists a new manual workflow once it exists on the default branch. It never runs on push/PR and never invokes Deploy. It installs Node 22/JDK 21/Android 36, syncs Capacitor, runs tests, builds signed AAB/APK, verifies signatures and uploads two separate artifacts: `localkart-android-aab` and `localkart-android-apk` (14-day retention).

In GitHub **Settings → Secrets and variables → Actions**, add these repository secrets:

| Secret | Value |
| --- | --- |
| `ANDROID_KEYSTORE_BASE64` | Base64 of the existing Play upload keystore (`.jks` or `.keystore`) |
| `ANDROID_KEYSTORE_PASSWORD` | Keystore password |
| `ANDROID_KEY_ALIAS` | Existing upload-key alias |
| `ANDROID_KEY_PASSWORD` | Password for that key (may equal the keystore password) |

To create the base64 value locally without printing it, use a secure location outside the repository:

```bash
umask 077
base64 < /secure/path/upload-keystore.jks | tr -d '\n' > /secure/path/upload-keystore.base64
```

Paste the file contents into GitHub's secret field; do not paste it into chat, the workflow, or Git. The workflow decodes to the runner's temporary directory, does not print credentials, and deletes the file even on failure. The existing Play upload key must match the app's signing history; generating a new unrelated key is not a substitute.

## Manual device checklist

- [ ] OTP login: request OTP, enter it, verify login and session persistence.
- [ ] Seller add product: choose a photo/video from the device (including multiple selection); take a photo and record a video through the native camera. Verify upload and playback/preview. Deny Camera permission and verify the actionable message; choose from device without granting broad media permissions. On Android 13+, verify library selection works without READ_MEDIA_IMAGES/VIDEO. Cancel capture and verify the input can be reopened.
- [ ] Header location: open the mobile header location button, select **Detect My Location**, and verify coordinates persist and the header shows a location. Repeat with permission denied, device Location off, and a timeout; verify the inline message and pincode fallback. Close and reopen the dialog after denial.
- [ ] Seller shop pin / checkout: use **Use current location**, verify that the map centers on the pin; deny permission and use search or tap/drag the map instead. On Android 12+, select **Approximate** (coarse only) and verify detection does not prompt again on each retry. Also test a phone browser separately from the installed shell.
- [ ] Order flow: browse, cart, checkout and order confirmation; verify the API calls reach `https://api.localkart.store`.
- [ ] Hardware Back: traverse multiple WebView pages, return to the root, then exit only at root. Verify a client-side route with no history returns to root first.
- [ ] External links: `tel:`, `mailto:`, WhatsApp/`wa.me` and another HTTPS link open in a system app, not inside the shell. Internal seller `target="_blank"` links stay in the shell.
- [ ] Disable Chrome (not Android System WebView), then launch and use LocalKart; verify that it still loads and that OTP, media and location work.
- [ ] App-lock Chrome, then repeat the launch and core flows; the shell must not prompt to unlock Chrome.
- [ ] Verify the native splash is plain white with no logo; verify the website's logo animation still appears on first open.
- [ ] Verify white status/navigation bars and dark icons (Android 8+; Android 7/7.1 cannot render dark navigation-bar icons natively). Verify the launcher icon is not cropped by circular/square masks.

### Android location troubleshooting

With the app installed and a device connected, inspect permission and provider state without sending location data:

```bash
adb shell dumpsys package store.localkart.twa | grep -A2 -E 'ACCESS_(COARSE|FINE)_LOCATION'
adb shell settings get secure location_mode   # 0 = off; 1/2/3 = enabled modes
adb shell cmd location is-location-enabled   # where supported by the device
```

On Android 12+, use **Settings → Apps → LocalKart Kadapa → Permissions → Location → Approximate** (or revoke fine and grant coarse with `adb shell pm revoke store.localkart.twa android.permission.ACCESS_FINE_LOCATION` and `adb shell pm grant store.localkart.twa android.permission.ACCESS_COARSE_LOCATION`). Retry detection; it should not request fine again. Then choose **Don't allow** and verify the inline permission message/manual fallback. Turn device **Location** off while permission remains granted and retry; expect the native warning and the web fallback. Compare with the same HTTPS page in the phone browser; browser site permission and Android app permission are separate.

## Launcher assets and production Deploy

The launcher icons are generated from `frontend/public/icon-512.png` without modifying the source. Regenerate with `mobile/scripts/generate-icons.sh` (ImageMagick `convert` required). The adaptive foreground artwork is 64/108 dp, inside Android's 66 dp safe circle; legacy and round icons are also provided.

The existing production `Deploy` workflow has an **unfiltered** `push` trigger on `main`. Merging this PR into `main` **will trigger the 58-minute production Deploy**, even though only `/mobile` and `.github/workflows/android-build.yml` change. Opening the PR, pushing the feature branch, or manually dispatching only Android Build does **not** trigger Deploy. The separate existing `CI` workflow runs on PRs to `main`; it is unchanged.
