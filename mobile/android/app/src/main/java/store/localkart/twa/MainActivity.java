package store.localkart.twa;

import android.Manifest;
import android.annotation.SuppressLint;
import android.app.Activity;
import android.content.ActivityNotFoundException;
import android.content.ClipData;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.graphics.Color;
import android.graphics.drawable.ColorDrawable;
import android.location.LocationManager;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Environment;
import android.os.Message;
import android.provider.MediaStore;
import android.view.Window;
import android.webkit.GeolocationPermissions;
import android.webkit.MimeTypeMap;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.Toast;
import androidx.activity.OnBackPressedCallback;
import androidx.activity.result.ActivityResult;
import androidx.activity.result.ActivityResultLauncher;
import androidx.activity.result.contract.ActivityResultContracts;
import androidx.appcompat.app.AlertDialog;
import androidx.core.content.ContextCompat;
import androidx.core.content.FileProvider;
import androidx.core.splashscreen.SplashScreen;
import androidx.core.view.WindowCompat;
import androidx.core.view.WindowInsetsControllerCompat;
import com.getcapacitor.Bridge;
import com.getcapacitor.BridgeActivity;
import com.getcapacitor.BridgeWebChromeClient;
import com.getcapacitor.BridgeWebViewClient;
import java.io.File;
import java.io.IOException;
import java.net.URISyntaxException;
import java.util.ArrayList;
import java.util.HashSet;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.concurrent.atomic.AtomicBoolean;

public class MainActivity extends BridgeActivity {
    private final Set<WebView> popups = new HashSet<>();
    private ShellChromeClient shellChromeClient;
    private boolean locationServicesWarningShown;
    private CaptureRequest captureRequest;
    private final ActivityResultLauncher<Intent> mediaCaptureLauncher = registerForActivityResult(
        new ActivityResultContracts.StartActivityForResult(), this::onMediaCaptureResult);
    private final ActivityResultLauncher<String> cameraPermissionLauncher = registerForActivityResult(
        new ActivityResultContracts.RequestPermission(), this::onCameraPermissionResult);
    private final ActivityResultLauncher<String[]> locationPermissionLauncher = registerForActivityResult(
        new ActivityResultContracts.RequestMultiplePermissions(), this::onLocationPermissionResult);
    private final ShellGeolocation shellGeolocation = new ShellGeolocation(
        new String[] { Manifest.permission.ACCESS_COARSE_LOCATION, Manifest.permission.ACCESS_FINE_LOCATION },
        permission -> ContextCompat.checkSelfPermission(this, permission) == PackageManager.PERMISSION_GRANTED,
        locationPermissionLauncher::launch);

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        SplashScreen.installSplashScreen(this);
        WindowCompat.setDecorFitsSystemWindows(getWindow(), false);
        super.onCreate(savedInstanceState);

        // BridgeActivity forces its own dark theme. Reapply ours and explicitly style the bars.
        setTheme(R.style.AppTheme_NoActionBar);
        getApplication().setTheme(R.style.AppTheme_NoActionBar);
        configureSystemBars();

        if (getBridge() != null && getBridge().getWebView() != null) {
            WebView webView = getBridge().getWebView();
            webView.getSettings().setSupportMultipleWindows(true);
            shellChromeClient = new ShellChromeClient(getBridge());
            webView.setWebChromeClient(shellChromeClient);
            getBridge().setWebViewClient(new ShellWebViewClient(getBridge()));
        }

        getOnBackPressedDispatcher().addCallback(this, new OnBackPressedCallback(true) {
            @Override
            public void handleOnBackPressed() {
                WebView webView = getBridge() == null ? null : getBridge().getWebView();
                if (webView != null) {
                    String current = webView.getUrl();
                    ShellNavigation.BackAction action = ShellNavigation.backAction(current, webView.canGoBack());
                    if (action == ShellNavigation.BackAction.HISTORY) {
                        webView.goBack();
                        return;
                    }
                    if (action == ShellNavigation.BackAction.ROOT) {
                        // A client-side replacement can discard the initial root history entry.
                        webView.loadUrl(ShellNavigation.ROOT_URL);
                        return;
                    }
                }
                setEnabled(false);
                getOnBackPressedDispatcher().onBackPressed();
            }
        });
    }

    @SuppressWarnings("deprecation") // Color setters are the minSdk 24 fallback; edge-to-edge uses the white window background.
    private void configureSystemBars() {
        Window window = getWindow();
        window.setBackgroundDrawable(new ColorDrawable(Color.WHITE));
        window.getDecorView().setBackgroundColor(Color.WHITE);
        window.setStatusBarColor(Color.WHITE);
        window.setNavigationBarColor(Color.WHITE);
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
            window.setNavigationBarDividerColor(Color.WHITE);
        }
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            window.setStatusBarContrastEnforced(false);
            window.setNavigationBarContrastEnforced(false);
        }
        WindowInsetsControllerCompat controller = WindowCompat.getInsetsController(window, window.getDecorView());
        controller.setAppearanceLightStatusBars(true);
        controller.setAppearanceLightNavigationBars(true);
    }

    private boolean handleNavigation(String value, boolean popup) {
        if (value == null || value.trim().isEmpty()) return true;
        if (popup && value.startsWith("about:blank")) return false; // Let the temporary window initialize.
        ShellNavigation.Target target = ShellNavigation.classify(value);
        if (target == ShellNavigation.Target.EXTERNAL) {
            openExternal(value);
            return true;
        }
        if (target == ShellNavigation.Target.BLOCK) return true;
        if (popup && getBridge() != null && getBridge().getWebView() != null) {
            WebView main = getBridge().getWebView();
            main.loadUrl(ShellNavigation.resolve(main.getUrl(), value));
            return true;
        }
        return false;
    }

    private void openExternal(String value) {
        String deepLink = ShellNavigation.whatsappDeepLink(value);
        if (deepLink != null) {
            try {
                startActivity(new Intent(Intent.ACTION_VIEW, Uri.parse(deepLink)));
                return;
            } catch (ActivityNotFoundException | SecurityException ignored) {
                // Fall back to the HTTPS link so Android can offer an installed browser.
            }
        }
        try {
            Intent intent;
            if (value.regionMatches(true, 0, "intent:", 0, 7)) {
                intent = Intent.parseUri(value, Intent.URI_INTENT_SCHEME);
                intent.addCategory(Intent.CATEGORY_BROWSABLE);
            } else {
                intent = new Intent(Intent.ACTION_VIEW, Uri.parse(value.replace(" ", "%20")));
            }
            try {
                startActivity(intent);
            } catch (ActivityNotFoundException ex) {
                String fallback = intent.getStringExtra("browser_fallback_url");
                if (fallback == null || fallback.isEmpty() || ShellNavigation.classify(fallback) != ShellNavigation.Target.EXTERNAL) {
                    throw ex;
                }
                startActivity(new Intent(Intent.ACTION_VIEW, Uri.parse(fallback)));
            }
        } catch (ActivityNotFoundException | URISyntaxException | SecurityException ignored) {
            Toast.makeText(this, R.string.external_link_unavailable, Toast.LENGTH_SHORT).show();
        }
    }

    private void destroyPopup(WebView popup) {
        if (popups.remove(popup)) {
            popup.stopLoading();
            popup.destroy();
        }
    }

    private void onLocationPermissionResult(Map<String, Boolean> result) {
        shellGeolocation.onPermissionResult(result);
    }

    private boolean locationServicesEnabled() {
        LocationManager manager = (LocationManager) getSystemService(LOCATION_SERVICE);
        if (manager == null) return true; // Unknown is not a reason to claim location is off.
        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) return manager.isLocationEnabled();
            return manager.isProviderEnabled(LocationManager.GPS_PROVIDER) || manager.isProviderEnabled(LocationManager.NETWORK_PROVIDER);
        } catch (SecurityException | IllegalArgumentException ignored) {
            return true;
        }
    }

    @Override
    public void onDestroy() {
        cancelCapture();
        if (shellChromeClient != null) shellChromeClient.dismissMediaChooser();
        for (WebView popup : new ArrayList<>(popups)) destroyPopup(popup);
        super.onDestroy();
    }

    private static final class CaptureRequest {
        final WebView view;
        final ValueCallback<Uri[]> callback;
        final WebChromeClient.FileChooserParams params;
        final boolean video;
        File file;
        Uri output;

        CaptureRequest(WebView view, ValueCallback<Uri[]> callback, WebChromeClient.FileChooserParams params, boolean video) {
            this.view = view;
            this.callback = callback;
            this.params = params;
            this.video = video;
        }
    }

    private void startCapture(WebView view, ValueCallback<Uri[]> callback, WebChromeClient.FileChooserParams params, boolean video) {
        cancelCapture();
        captureRequest = new CaptureRequest(view, callback, params, video);
        if (ContextCompat.checkSelfPermission(this, Manifest.permission.CAMERA) == PackageManager.PERMISSION_GRANTED) {
            launchCapture();
        } else {
            cameraPermissionLauncher.launch(Manifest.permission.CAMERA);
        }
    }

    private void onCameraPermissionResult(boolean granted) {
        if (captureRequest == null) return;
        if (!granted) {
            Toast.makeText(this, R.string.media_camera_permission_denied, Toast.LENGTH_LONG).show();
            cancelCapture();
            return;
        }
        launchCapture();
    }

    private void launchCapture() {
        CaptureRequest request = captureRequest;
        if (request == null) return;
        Intent intent = new Intent(request.video ? MediaStore.ACTION_VIDEO_CAPTURE : MediaStore.ACTION_IMAGE_CAPTURE);
        if (intent.resolveActivity(getPackageManager()) == null) {
            fallbackCaptureToLibrary(request);
            return;
        }
        try {
            File directory = getExternalFilesDir(request.video ? Environment.DIRECTORY_MOVIES : Environment.DIRECTORY_PICTURES);
            if (directory == null) throw new IOException("Capture directory unavailable");
            if (!directory.exists() && !directory.mkdirs()) throw new IOException("Capture directory unavailable");
            request.file = File.createTempFile(ShellMediaCapture.filenamePrefix(request.video), ShellMediaCapture.filenameExtension(request.video), directory);
            request.output = FileProvider.getUriForFile(this, getPackageName() + ".fileprovider", request.file);
            intent.putExtra(MediaStore.EXTRA_OUTPUT, request.output);
            intent.setClipData(ClipData.newRawUri("", request.output));
            intent.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_GRANT_WRITE_URI_PERMISSION);
            mediaCaptureLauncher.launch(intent);
        } catch (ActivityNotFoundException | SecurityException | IOException | IllegalArgumentException ignored) {
            fallbackCaptureToLibrary(request);
        }
    }

    private void fallbackCaptureToLibrary(CaptureRequest request) {
        if (captureRequest != request) return;
        Toast.makeText(this, R.string.media_camera_unavailable, Toast.LENGTH_LONG).show();
        captureRequest = null;
        if (request.file != null) request.file.delete();
        if (shellChromeClient != null) shellChromeClient.showLibrary(request.view, request.callback, request.params, request.video ? "video/*" : "image/*", true);
        else request.callback.onReceiveValue(null);
    }

    private void onMediaCaptureResult(ActivityResult result) {
        CaptureRequest request = captureRequest;
        if (request == null) return;
        captureRequest = null;
        Intent data = result.getData();
        Uri returned = data == null ? null : data.getData();
        boolean outputHasData = request.file != null && request.file.exists() && request.file.length() > 0;
        ShellMediaCapture.Result outcome = ShellMediaCapture.result(result.getResultCode(), outputHasData, returned != null);
        if (outcome == ShellMediaCapture.Result.OUTPUT) {
            request.callback.onReceiveValue(new Uri[] { request.output });
        } else if (outcome == ShellMediaCapture.Result.RETURNED_URI) {
            request.callback.onReceiveValue(new Uri[] { returned });
        } else {
            if (result.getResultCode() == Activity.RESULT_OK) Toast.makeText(this, R.string.media_capture_empty, Toast.LENGTH_LONG).show();
            request.callback.onReceiveValue(null);
        }
        if (outcome != ShellMediaCapture.Result.OUTPUT && request.file != null) request.file.delete();
    }

    private void cancelCapture() {
        CaptureRequest request = captureRequest;
        captureRequest = null;
        if (request != null) {
            if (request.file != null) request.file.delete();
            request.callback.onReceiveValue(null);
        }
    }

    private final class ShellWebViewClient extends BridgeWebViewClient {
        ShellWebViewClient(Bridge bridge) {
            super(bridge);
        }

        @Override
        public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
            if (!request.isForMainFrame()) return false;
            if (handleNavigation(request.getUrl().toString(), false)) return true;
            return super.shouldOverrideUrlLoading(view, request);
        }

        @Override
        @SuppressWarnings("deprecation")
        public boolean shouldOverrideUrlLoading(WebView view, String url) {
            String resolved = ShellNavigation.resolve(view.getUrl(), url);
            if (handleNavigation(resolved, false)) return true;
            return getBridge().launchIntent(Uri.parse(resolved));
        }
    }

    private final class ShellChromeClient extends BridgeWebChromeClient {
        private AlertDialog mediaChooser;

        ShellChromeClient(Bridge bridge) {
            super(bridge);
        }

        @Override
        public void onGeolocationPermissionsShowPrompt(String origin, GeolocationPermissions.Callback callback) {
            if (origin == null) return;
            shellGeolocation.show(origin, allowed -> {
                callback.invoke(origin, allowed, false);
                if (allowed) {
                    if (!locationServicesEnabled()) {
                        if (!locationServicesWarningShown) {
                            Toast.makeText(MainActivity.this, R.string.location_services_off, Toast.LENGTH_LONG).show();
                            locationServicesWarningShown = true;
                        }
                    } else {
                        locationServicesWarningShown = false;
                    }
                }
            });
        }

        @Override
        public boolean onShowFileChooser(WebView view, ValueCallback<Uri[]> callback, FileChooserParams params) {
            String[] accept = normalizedAccept(params.getAcceptTypes());
            boolean image = accepts(accept, "image/");
            boolean video = accepts(accept, "video/");
            boolean capture = params.isCaptureEnabled();
            if (!image && !video) {
                if (capture) { startCapture(view, callback, params, false); return true; }
                return showLibrary(view, callback, params, null, false);
            }
            if (capture && image != video) {
                startCapture(view, callback, params, video);
                return true;
            }

            // The system picker handles library/multiple selection; capture has its own permission/result launchers.
            List<Integer> labels = new ArrayList<>();
            if (!capture) labels.add(R.string.media_chooser_library);
            if (image) labels.add(R.string.media_chooser_photo);
            if (video) labels.add(R.string.media_chooser_video);
            String[] choices = new String[labels.size()];
            for (int i = 0; i < labels.size(); i++) choices[i] = getString(labels.get(i));
            AtomicBoolean answered = new AtomicBoolean(false);
            mediaChooser = new AlertDialog.Builder(view.getContext())
                .setTitle(R.string.media_chooser_title)
                .setItems(choices, (dialog, index) -> {
                    if (!answered.compareAndSet(false, true)) return;
                    int choice = labels.get(index);
                    if (choice == R.string.media_chooser_photo) {
                        startCapture(view, callback, params, false);
                    } else if (choice == R.string.media_chooser_video) {
                        startCapture(view, callback, params, true);
                    } else {
                        showLibrary(view, callback, params, null, false);
                    }
                })
                .setOnDismissListener(dialog -> {
                    if (answered.compareAndSet(false, true)) callback.onReceiveValue(null);
                })
                .create();
            mediaChooser.show();
            return true;
        }

        boolean showLibrary(WebView view, ValueCallback<Uri[]> callback, WebChromeClient.FileChooserParams params, String forcedType, boolean single) {
            String[] types = forcedType == null ? normalizedAccept(params.getAcceptTypes()) : new String[] { forcedType };
            return super.onShowFileChooser(view, callback, new MediaParams(params, types, false, single));
        }

        void dismissMediaChooser() {
            if (mediaChooser != null && mediaChooser.isShowing()) mediaChooser.dismiss();
        }

        @Override
        @SuppressLint("SetJavaScriptEnabled")
        public boolean onCreateWindow(WebView view, boolean isDialog, boolean isUserGesture, Message resultMsg) {
            if (!(resultMsg.obj instanceof WebView.WebViewTransport)) return false;
            WebView popup = new WebView(view.getContext());
            popups.add(popup);
            popup.getSettings().setJavaScriptEnabled(true);
            popup.getSettings().setDomStorageEnabled(true);
            popup.setWebViewClient(new WebViewClient() {
                @Override
                public boolean shouldOverrideUrlLoading(WebView window, WebResourceRequest request) {
                    if (!request.isForMainFrame()) return false;
                    return routePopup(window, request.getUrl().toString());
                }

                @Override
                @SuppressWarnings("deprecation")
                public boolean shouldOverrideUrlLoading(WebView window, String url) {
                    return routePopup(window, url);
                }

                private boolean routePopup(WebView window, String url) {
                    if (url == null || url.trim().isEmpty() || url.startsWith("about:blank")) return false;
                    boolean handled = handleNavigation(url, true);
                    window.post(() -> destroyPopup(window));
                    return handled;
                }
            });
            ((WebView.WebViewTransport) resultMsg.obj).setWebView(popup);
            resultMsg.sendToTarget();
            return true;
        }

        @Override
        public void onCloseWindow(WebView window) {
            if (popups.contains(window)) destroyPopup(window);
            else super.onCloseWindow(window);
        }
    }

    private static String[] normalizedAccept(String[] types) {
        List<String> normalized = new ArrayList<>();
        if (types == null) return new String[0];
        for (String entry : types) {
            if (entry == null) continue;
            for (String part : entry.split(",")) {
                String type = part.trim().toLowerCase(Locale.ROOT);
                if (!type.isEmpty() && !normalized.contains(type)) normalized.add(type);
            }
        }
        return normalized.toArray(new String[0]);
    }

    private static boolean accepts(String[] types, String prefix) {
        for (String type : types) if (type.startsWith(prefix)) return true;
        return false;
    }

    private static String[] mimeTypes(String[] types) {
        List<String> result = new ArrayList<>();
        MimeTypeMap map = MimeTypeMap.getSingleton();
        for (String type : types) {
            if (type.startsWith(".")) {
                String mime = map.getMimeTypeFromExtension(type.substring(1));
                if (mime != null && !result.contains(mime)) result.add(mime);
            } else if (type.contains("/") && !result.contains(type)) result.add(type);
        }
        return result.toArray(new String[0]);
    }

    private static final class MediaParams extends WebChromeClient.FileChooserParams {
        private final WebChromeClient.FileChooserParams original;
        private final String[] accept;
        private final boolean capture;
        private final boolean single;

        MediaParams(WebChromeClient.FileChooserParams original, String[] accept, boolean capture, boolean single) {
            this.original = original;
            this.accept = accept;
            this.capture = capture;
            this.single = single;
        }

        @Override public int getMode() { return single || capture ? MODE_OPEN : original.getMode(); }
        @Override public String[] getAcceptTypes() { return accept; }
        @Override public boolean isCaptureEnabled() { return capture; }
        @Override public CharSequence getTitle() { return original.getTitle(); }
        @Override public String getFilenameHint() { return original.getFilenameHint(); }
        @Override public Intent createIntent() {
            Intent intent = original.createIntent();
            intent.setAction(Intent.ACTION_GET_CONTENT);
            intent.addCategory(Intent.CATEGORY_OPENABLE);
            intent.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
            String[] types = mimeTypes(accept);
            if (types.length == 1) intent.setType(types[0]);
            else if (types.length > 1) {
                intent.setType("*/*");
                intent.putExtra(Intent.EXTRA_MIME_TYPES, types);
            }
            if (!capture && getMode() == MODE_OPEN_MULTIPLE) intent.putExtra(Intent.EXTRA_ALLOW_MULTIPLE, true);
            return intent;
        }
    }
}
