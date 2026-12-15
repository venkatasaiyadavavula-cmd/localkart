const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '..');
const repo = path.resolve(root, '..');
const read = (file) => fs.readFileSync(path.join(root, file), 'utf8');
const config = JSON.parse(read('capacitor.config.json'));
const manifest = read('android/app/src/main/AndroidManifest.xml');
const gradle = read('android/app/build.gradle');
const variables = read('android/variables.gradle');
const main = read('android/app/src/main/java/store/localkart/twa/MainActivity.java');
const styles = read('android/app/src/main/res/values/styles.xml');
const workflow = fs.readFileSync(path.join(repo, '.github/workflows/android-build.yml'), 'utf8');

function pngSize(file) {
  const data = fs.readFileSync(path.join(root, file));
  assert.equal(data.subarray(1, 4).toString(), 'PNG');
  return [data.readUInt32BE(16), data.readUInt32BE(20), data[25]];
}

test('Capacitor is pinned and only the production site and API are allowed', () => {
  assert.equal(config.appId, 'store.localkart.twa');
  assert.equal(config.appName, 'LocalKart Kadapa');
  assert.equal(config.webDir, 'www');
  assert.deepEqual(config.server, {
    url: 'https://localkart.store', cleartext: false,
    allowNavigation: ['localkart.store', 'api.localkart.store'],
  });
  assert.equal(config.android.allowMixedContent, false);
  assert.equal(config.android.backgroundColor, '#FFFFFF');
  assert.equal(config.plugins.SystemBars.style, 'LIGHT');
  const pkg = JSON.parse(read('package.json'));
  for (const name of ['@capacitor/core', '@capacitor/android']) assert.equal(pkg.dependencies[name], '8.7.1');
  assert.equal(pkg.devDependencies['@capacitor/cli'], '8.7.1');
  assert.match(read('www/index.html'), /LocalKart Kadapa/);
});

test('Android targets 36, supports 24 and preserves the Play update identity', () => {
  assert.match(gradle, /namespace = "store\.localkart\.twa"/);
  assert.match(gradle, /applicationId "store\.localkart\.twa"/);
  assert.match(gradle, /versionCode 6\b/);
  assert.match(gradle, /versionName "1\.0\.5"/);
  assert.equal(JSON.parse(read('package.json')).version, '1.0.5');
  assert.equal(JSON.parse(read('package-lock.json')).packages[''].version, '1.0.5');
  assert.match(variables, /minSdkVersion = 24/);
  assert.match(variables, /compileSdkVersion = 36/);
  assert.match(variables, /targetSdkVersion = 36/);
  assert.match(manifest, /android:usesCleartextTraffic="false"/);
  assert.doesNotMatch(manifest, /com\.android\.chrome|browser-actions|android\.support\.customtabs/);
});

test('manifest includes native camera, geolocation and capture visibility', () => {
  for (const permission of ['INTERNET', 'CAMERA', 'ACCESS_COARSE_LOCATION', 'ACCESS_FINE_LOCATION']) {
    assert.match(manifest, new RegExp(`android:name="android\.permission\.${permission}"`));
  }
  assert.match(manifest, /android\.media\.action\.IMAGE_CAPTURE/);
  assert.match(manifest, /android\.media\.action\.VIDEO_CAPTURE/);
  assert.match(manifest, /androidx\.core\.content\.FileProvider/);
  assert.match(manifest, /\$\{applicationId\}\.fileprovider/);
  assert.match(read('android/app/src/main/res/xml/file_paths.xml'), /external-files-path name="my_images" path="Pictures\/"/);
  assert.match(read('android/app/src/main/res/xml/file_paths.xml'), /external-files-path name="my_videos" path="Movies\/"/);
  assert.doesNotMatch(manifest, /<uses-permission[^>]*android\.permission\.(?:READ_MEDIA_IMAGES|READ_MEDIA_VIDEO|READ_EXTERNAL_STORAGE)/);
  assert.match(manifest, /ACTION_GET_CONTENT grants per-file access/);
});

test('native Back, popups, external links and system bars are wired', () => {
  assert.match(main, /getOnBackPressedDispatcher\(\)\.addCallback/);
  assert.match(main, /webView\.canGoBack\(\)/);
  assert.match(main, /webView\.goBack\(\)/);
  assert.match(main, /webView\.loadUrl\(ShellNavigation\.ROOT_URL\)/);
  assert.match(main, /setSupportMultipleWindows\(true\)/);
  assert.match(main, /onCreateWindow\(/);
  assert.match(main, /WebView\.WebViewTransport/);
  assert.match(main, /Intent\.ACTION_VIEW/);
  assert.match(main, /shellGeolocation\.show\(origin/);
  assert.match(main, /new ActivityResultContracts\.RequestMultiplePermissions\(\)/);
  assert.match(main, /this::onLocationPermissionResult/);
  assert.match(main, /locationPermissionLauncher::launch/);
  assert.match(main, /callback\.invoke\(origin, allowed, false\)/);
  assert.doesNotMatch(main, /super\.onGeolocationPermissionsShowPrompt/);
  assert.match(main, /super\.onShowFileChooser/);
  assert.match(main, /setAppearanceLightStatusBars\(true\)/);
  assert.match(main, /setAppearanceLightNavigationBars\(true\)/);
  assert.match(main, /setStatusBarColor\(Color\.WHITE\)/);
  assert.match(main, /setNavigationBarColor\(Color\.WHITE\)/);
});

test('Android location services off are surfaced separately from permission denial', () => {
  assert.match(main, /if \(allowed\)/);
  assert.match(main, /if \(!locationServicesEnabled\(\)\)/);
  assert.match(main, /if \(!locationServicesWarningShown\)/);
  assert.match(main, /manager\.isLocationEnabled\(\)/);
  assert.match(main, /manager\.isProviderEnabled\(LocationManager\.GPS_PROVIDER\)/);
  assert.match(main, /manager\.isProviderEnabled\(LocationManager\.NETWORK_PROVIDER\)/);
  assert.match(read('android/app/src/main/res/values/strings.xml'), /name="location_services_off"[^>]*>Device location is off/);
});

test('native media capture handles permission denial and empty camera results safely', () => {
  assert.match(main, /new ActivityResultContracts\.RequestPermission\(\)/);
  assert.match(main, /new ActivityResultContracts\.StartActivityForResult\(\)/);
  assert.match(main, /MediaStore\.ACTION_VIDEO_CAPTURE/);
  assert.match(main, /MediaStore\.EXTRA_OUTPUT/);
  assert.match(main, /ClipData\.newRawUri/);
  assert.match(main, /ShellMediaCapture\.result\(result\.getResultCode\(\), outputHasData, returned != null\)/);
  assert.match(main, /Intent\.ACTION_GET_CONTENT/);
  assert.match(main, /Intent\.CATEGORY_OPENABLE/);
  assert.match(main, /Intent\.FLAG_GRANT_READ_URI_PERMISSION/);
  assert.match(main, /Intent\.EXTRA_ALLOW_MULTIPLE/);
  assert.match(main, /getMimeTypeFromExtension/);
  assert.match(read('android/app/src/main/res/values/strings.xml'), /Camera permission denied/);
});

test('native splash is white and has no logo, including Android 12+', () => {
  assert.match(read('android/app/src/main/res/values/colors.xml'), /#FFFFFF/);
  assert.match(styles, /windowSplashScreenBackground">@color\/shell_white/);
  assert.match(styles, /windowSplashScreenAnimatedIcon">@drawable\/splash_icon_transparent/);
  assert.match(styles, /windowSplashScreenAnimationDuration">0/);
  assert.match(read('android/app/src/main/res/drawable/splash_icon_transparent.xml'), /@android:color\/transparent/);
  assert.doesNotMatch(styles, /@drawable\/splash(?:["<]|$)|ic_launcher|logo/);
  assert.equal(fs.existsSync(path.join(root, 'android/app/src/main/res/drawable/splash.png')), false);
});

test('launcher icons include all densities and safe adaptive foregrounds', () => {
  for (const [density, legacy, foreground] of [['mdpi',48,108],['hdpi',72,162],['xhdpi',96,216],['xxhdpi',144,324],['xxxhdpi',192,432]]) {
    for (const name of ['ic_launcher', 'ic_launcher_round']) assert.deepEqual(pngSize(`android/app/src/main/res/mipmap-${density}/${name}.png`).slice(0, 2), [legacy, legacy]);
    const data = pngSize(`android/app/src/main/res/mipmap-${density}/ic_launcher_foreground.png`);
    assert.deepEqual(data.slice(0, 2), [foreground, foreground]);
    assert.equal(data[2], 6);
  }
  for (const name of ['ic_launcher', 'ic_launcher_round']) {
    const adaptive = read(`android/app/src/main/res/mipmap-anydpi-v26/${name}.xml`);
    assert.match(adaptive, /<adaptive-icon/);
    assert.match(adaptive, /@mipmap\/ic_launcher_foreground/);
  }
  assert.match(read('scripts/generate-icons.sh'), /frontend\/public\/icon-512\.png/);
  assert.match(read('scripts/generate-icons.sh'), /640x640/);
});

test('manual signing workflow uses secrets without printing them and uploads both outputs', () => {
  assert.match(workflow, /on:\n  workflow_dispatch:/);
  assert.doesNotMatch(workflow, /\n  (push|pull_request|schedule|workflow_call|workflow_run):/);
  for (const secret of ['ANDROID_KEYSTORE_BASE64', 'ANDROID_KEYSTORE_PASSWORD', 'ANDROID_KEY_ALIAS', 'ANDROID_KEY_PASSWORD']) {
    assert.match(workflow, new RegExp(`secrets\\.${secret}`));
  }
  assert.match(workflow, /bundleRelease assembleRelease/);
  assert.match(workflow, /app-release\.aab/);
  assert.match(workflow, /app-release\.apk/);
  assert.match(workflow, /jarsigner -verify/);
  assert.match(workflow, /apksigner" verify/);
  assert.doesNotMatch(workflow, /echo[^\n]*\$\{?(ANDROID_KEYSTORE|ANDROID_KEY_ALIAS|ANDROID_KEY_PASSWORD)/);
  for (const variable of ['ANDROID_KEYSTORE_PATH', 'ANDROID_KEYSTORE_PASSWORD', 'ANDROID_KEY_ALIAS', 'ANDROID_KEY_PASSWORD']) {
    assert.ok(gradle.includes(`System.getenv('${variable}')`));
  }
  assert.match(gradle, /signingConfig signingConfigs\.release/);
});

test('generated and secret files are ignored', () => {
  const ignore = read('.gitignore');
  for (const entry of ['node_modules/', '**/build/', '*.keystore', '*.jks', '*.apk', '*.aab']) assert.ok(ignore.includes(entry), entry);
});
