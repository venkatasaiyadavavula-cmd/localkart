package store.localkart.twa;

import android.Manifest;
import android.annotation.SuppressLint;
import android.content.ActivityNotFoundException;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.graphics.Color;
import android.graphics.drawable.ColorDrawable;
import android.location.LocationManager;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Message;
import android.view.Window;
import android.webkit.GeolocationPermissions;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.Toast;
import androidx.activity.OnBackPressedCallback;
import androidx.activity.result.ActivityResultLauncher;
import androidx.activity.result.contract.ActivityResultContracts;
import androidx.appcompat.app.AlertDialog;
import androidx.core.content.ContextCompat;
import androidx.core.splashscreen.SplashScreen;
import androidx.core.view.WindowCompat;
import androidx.core.view.WindowInsetsControllerCompat;
import com.getcapacitor.Bridge;
import com.getcapacitor.BridgeActivity;
import com.getcapacitor.BridgeWebChromeClient;
import com.getcapacitor.BridgeWebViewClient;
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
        if (shellChromeClient != null) shellChromeClient.dismissMediaChooser();
        for (WebView popup : new ArrayList<>(popups)) destroyPopup(popup);
        super.onDestroy();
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
                if (capture) return super.onShowFileChooser(view, callback, new MediaParams(params, new String[] { "image/*" }, true));
                return super.onShowFileChooser(view, callback, params);
            }
            if (capture && image != video) {
                String type = image ? "image/*" : "video/*";
                return super.onShowFileChooser(view, callback, new MediaParams(params, new String[] { type }, true));
            }

            // The native picker handles library/multiple selection; Capacitor handles the camera and permissions.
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
                        super.onShowFileChooser(view, callback, new MediaParams(params, new String[] { "image/*" }, true));
                    } else if (choice == R.string.media_chooser_video) {
                        super.onShowFileChooser(view, callback, new MediaParams(params, new String[] { "video/*" }, true));
                    } else {
                        super.onShowFileChooser(view, callback, new MediaParams(params, accept, false));
                    }
                })
                .setOnDismissListener(dialog -> {
                    if (answered.compareAndSet(false, true)) callback.onReceiveValue(null);
                })
                .create();
            mediaChooser.show();
            return true;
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

    private static final class MediaParams extends WebChromeClient.FileChooserParams {
        private final WebChromeClient.FileChooserParams original;
        private final String[] accept;
        private final boolean capture;

        MediaParams(WebChromeClient.FileChooserParams original, String[] accept, boolean capture) {
            this.original = original;
            this.accept = accept;
            this.capture = capture;
        }

        @Override public int getMode() { return capture ? MODE_OPEN : original.getMode(); }
        @Override public String[] getAcceptTypes() { return accept; }
        @Override public boolean isCaptureEnabled() { return capture; }
        @Override public CharSequence getTitle() { return original.getTitle(); }
        @Override public String getFilenameHint() { return original.getFilenameHint(); }
        @Override public Intent createIntent() {
            Intent intent = original.createIntent();
            if (accept.length == 1) {
                intent.setType(accept[0]);
            } else if (accept.length > 1) {
                intent.setType("*/*");
                intent.putExtra(Intent.EXTRA_MIME_TYPES, accept);
            }
            if (!capture && getMode() == MODE_OPEN_MULTIPLE) intent.putExtra(Intent.EXTRA_ALLOW_MULTIPLE, true);
            return intent;
        }
    }
}
