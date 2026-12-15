package store.localkart.twa;

import java.util.ArrayDeque;
import java.util.Map;
import java.util.Queue;
import java.util.function.Consumer;
import java.util.function.Predicate;

/** Keeps WebView location prompts separate from Capacitor's media permission listener. */
final class ShellGeolocation {
    private final String[] permissions;
    private final Predicate<String> isGranted;
    private final Consumer<String[]> requestPermissions;
    private final Queue<Consumer<Boolean>> pending = new ArrayDeque<>();
    private boolean requesting;

    ShellGeolocation(String[] permissions, Predicate<String> isGranted, Consumer<String[]> requestPermissions) {
        this.permissions = permissions.clone();
        this.isGranted = isGranted;
        this.requestPermissions = requestPermissions;
    }

    void show(String origin, Consumer<Boolean> callback) {
        if (!ShellNavigation.isTrustedOrigin(origin)) {
            deliver(callback, false);
            return;
        }
        if (requesting) {
            pending.add(callback);
            return;
        }
        if (hasLocationPermission()) {
            deliver(callback, true);
            return;
        }
        pending.add(callback);
        requesting = true;
        try {
            requestPermissions.accept(permissions.clone());
        } catch (RuntimeException ignored) {
            requesting = false;
            while (!pending.isEmpty()) deliver(pending.remove(), false);
        }
    }

    void onPermissionResult(Map<String, Boolean> result) {
        if (!requesting) return;
        requesting = false;
        boolean granted = hasLocationPermission();
        for (String permission : permissions) {
            if (Boolean.TRUE.equals(result.get(permission))) granted = true;
        }
        while (!pending.isEmpty()) deliver(pending.remove(), granted);
    }

    private static void deliver(Consumer<Boolean> callback, boolean granted) {
        try {
            callback.accept(granted);
        } catch (RuntimeException ignored) {
            // A navigated/destroyed WebView can invalidate its callback; do not block other prompts.
        }
    }

    private boolean hasLocationPermission() {
        // Android 12+ allows approximate (coarse) without precise (fine). Either grants location access.
        for (String permission : permissions) if (isGranted.test(permission)) return true;
        return false;
    }
}
