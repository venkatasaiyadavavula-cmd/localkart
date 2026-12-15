package store.localkart.twa;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertTrue;

import java.util.ArrayList;
import java.util.Arrays;
import java.util.Collections;
import java.util.HashMap;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import org.junit.Test;

public class ShellGeolocationTest {
    private static final String COARSE = "android.permission.ACCESS_COARSE_LOCATION";
    private static final String FINE = "android.permission.ACCESS_FINE_LOCATION";
    private static final String ORIGIN = "https://localkart.store";

    private static final class Harness {
        final Set<String> granted = new HashSet<>();
        final List<String[]> requests = new ArrayList<>();
        final List<Boolean> callbacks = new ArrayList<>();
        final ShellGeolocation location = new ShellGeolocation(new String[] { COARSE, FINE }, granted::contains, requests::add);

        void show(String origin) { location.show(origin, callbacks::add); }

        void result(boolean coarse, boolean fine) {
            Map<String, Boolean> result = new HashMap<>();
            result.put(COARSE, coarse);
            result.put(FINE, fine);
            location.onPermissionResult(result);
        }
    }

    @Test public void coarseOnlyIsAcceptedImmediatelyWithoutAnotherPermissionPrompt() {
        Harness h = new Harness();
        h.granted.add(COARSE);
        h.show(ORIGIN);
        assertEquals(Collections.singletonList(true), h.callbacks);
        assertTrue(h.requests.isEmpty());
    }

    @Test public void fineOnlyIsAlsoSufficient() {
        Harness h = new Harness();
        h.granted.add(FINE);
        h.show(ORIGIN);
        assertEquals(Collections.singletonList(true), h.callbacks);
        assertTrue(h.requests.isEmpty());
    }

    @Test public void untrustedOriginIsDeniedWithoutRequestingNativePermissions() {
        Harness h = new Harness();
        h.show("https://evil.localkart.store");
        h.show("http://localkart.store");
        assertEquals(Arrays.asList(false, false), h.callbacks);
        assertTrue(h.requests.isEmpty());
    }

    @Test public void simultaneousRequestsAreQueuedAndAllReceiveTheApproximateResult() {
        Harness h = new Harness();
        h.show(ORIGIN);
        h.show("https://api.localkart.store");
        assertEquals(1, h.requests.size());
        assertEquals(Arrays.asList(COARSE, FINE), Arrays.asList(h.requests.get(0)));
        assertTrue(h.callbacks.isEmpty());
        h.result(true, false);
        assertEquals(Arrays.asList(true, true), h.callbacks);
        h.location.onPermissionResult(Collections.emptyMap());
        assertEquals(2, h.callbacks.size());
    }

    @Test public void deniedResultIsDeliveredOnceToEveryPendingRequestAndCanBeRetried() {
        Harness h = new Harness();
        h.show(ORIGIN);
        h.show(ORIGIN);
        h.result(false, false);
        assertEquals(Arrays.asList(false, false), h.callbacks);
        h.location.onPermissionResult(Collections.emptyMap());
        assertEquals(2, h.callbacks.size());
        h.show(ORIGIN);
        assertEquals(2, h.requests.size());
        h.result(false, true);
        assertEquals(Arrays.asList(false, false, true), h.callbacks);
    }

    @Test public void launcherFailureDeniesPendingWebViewCallbacks() {
        List<Boolean> callbacks = new ArrayList<>();
        ShellGeolocation location = new ShellGeolocation(new String[] { COARSE, FINE }, permission -> false, permissions -> {
            throw new IllegalStateException("launcher unavailable");
        });
        location.show(ORIGIN, callbacks::add);
        assertEquals(Collections.singletonList(false), callbacks);
    }

    @Test public void invalidatedWebViewCallbackDoesNotBlockOtherQueuedPrompts() {
        Harness h = new Harness();
        h.location.show(ORIGIN, allowed -> { throw new IllegalStateException("destroyed"); });
        h.show(ORIGIN);
        h.result(true, false);
        assertEquals(Collections.singletonList(true), h.callbacks);
    }

    @Test public void cancellationOrEmptyResultsDoNotGrantAndAnUntrustedPromptDoesNotJoinTheQueue() {
        Harness h = new Harness();
        h.show(ORIGIN);
        h.show("https://localkart.store.evil.test");
        assertEquals(Collections.singletonList(false), h.callbacks);
        h.location.onPermissionResult(Collections.emptyMap());
        assertEquals(Arrays.asList(false, false), h.callbacks);
        assertFalse(h.requests.isEmpty());
    }
}
