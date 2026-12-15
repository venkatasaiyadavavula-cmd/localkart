package store.localkart.twa;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertNull;
import static org.junit.Assert.assertTrue;

import org.junit.Test;

public class ShellNavigationTest {
    @Test public void onlyExactHttpsHostsStayInTheWebView() {
        assertEquals(ShellNavigation.Target.INTERNAL, ShellNavigation.classify("https://localkart.store/seller/products"));
        assertEquals(ShellNavigation.Target.INTERNAL, ShellNavigation.classify("https://api.localkart.store/api/v1/products"));
        assertEquals(ShellNavigation.Target.INTERNAL, ShellNavigation.classify("https://LOCALKART.STORE:443/?x=1#top"));
        assertEquals(ShellNavigation.Target.INTERNAL, ShellNavigation.classify("/seller/orders"));
        assertEquals(ShellNavigation.Target.INTERNAL, ShellNavigation.classify("?page=2"));
        assertEquals(ShellNavigation.Target.EXTERNAL, ShellNavigation.classify("https://localkart.store.evil.test/"));
        assertEquals(ShellNavigation.Target.EXTERNAL, ShellNavigation.classify("https://evil-localkart.store/"));
        assertEquals(ShellNavigation.Target.EXTERNAL, ShellNavigation.classify("https://www.localkart.store/"));
        assertEquals(ShellNavigation.Target.EXTERNAL, ShellNavigation.classify("https://localkart.store@evil.test/"));
        assertEquals(ShellNavigation.Target.BLOCK, ShellNavigation.classify("https://evil@localkart.store/"));
        assertEquals(ShellNavigation.Target.BLOCK, ShellNavigation.classify("https://localkart.store:444/"));
    }

    @Test public void cleartextToOurHostsAndInternalProxyPathsAreBlocked() {
        assertEquals(ShellNavigation.Target.BLOCK, ShellNavigation.classify("http://localkart.store/"));
        assertEquals(ShellNavigation.Target.BLOCK, ShellNavigation.classify("http://api.localkart.store/api/v1"));
        assertEquals(ShellNavigation.Target.BLOCK, ShellNavigation.classify("https://localkart.store/_capacitor_file_/private"));
        assertEquals(ShellNavigation.Target.BLOCK, ShellNavigation.classify("https://localkart.store/_capacitor_content_/private"));
        assertEquals(ShellNavigation.Target.BLOCK, ShellNavigation.classify("file:///etc/passwd"));
        assertEquals(ShellNavigation.Target.BLOCK, ShellNavigation.classify("content://private/file"));
        assertEquals(ShellNavigation.Target.BLOCK, ShellNavigation.classify("javascript:alert(1)"));
        assertEquals(ShellNavigation.Target.BLOCK, ShellNavigation.classify("about:blank"));
        assertEquals(ShellNavigation.Target.EXTERNAL, ShellNavigation.classify("http://example.com/"));
    }

    @Test public void externalSchemesAndWhatsAppOpenInSystemApps() {
        assertEquals(ShellNavigation.Target.EXTERNAL, ShellNavigation.classify("tel:+919000000000"));
        assertEquals(ShellNavigation.Target.EXTERNAL, ShellNavigation.classify("mailto:support@localkart.store"));
        assertEquals(ShellNavigation.Target.EXTERNAL, ShellNavigation.classify("https://wa.me/919000000000?text=Hello%20there"));
        assertEquals(ShellNavigation.Target.EXTERNAL, ShellNavigation.classify("whatsapp://send?phone=919000000000"));
        assertEquals(ShellNavigation.Target.EXTERNAL, ShellNavigation.classify("intent://example.com/#Intent;scheme=https;end"));
        assertEquals(ShellNavigation.Target.EXTERNAL, ShellNavigation.classify("geo:14.47,78.82"));
        assertEquals(ShellNavigation.Target.EXTERNAL, ShellNavigation.classify("https://example.com/"));
    }

    @Test public void whatsappShareLinksPreferTheNativeAppAndPreserveText() {
        assertEquals("whatsapp://send?phone=919000000000&text=Hello%20there", ShellNavigation.whatsappDeepLink("https://wa.me/919000000000?text=Hello%20there"));
        assertEquals("whatsapp://send?phone=919000000000&text=Hi", ShellNavigation.whatsappDeepLink("https://wa.me/+919000000000?text=Hi"));
        assertEquals("whatsapp://send?text=Hi", ShellNavigation.whatsappDeepLink("https://wa.me/?text=Hi"));
        assertEquals("whatsapp://send?phone=919000000000&text=Hi", ShellNavigation.whatsappDeepLink("https://api.whatsapp.com/send?phone=919000000000&text=Hi"));
        assertNull(ShellNavigation.whatsappDeepLink("https://whatsapp.com/"));
        assertNull(ShellNavigation.whatsappDeepLink("https://wa.me.evil.test/919000000000"));
    }

    @Test public void onlyTheSiteRootExitsAndNonRootWithoutHistoryReturnsToRoot() {
        assertTrue(ShellNavigation.isRoot("https://localkart.store"));
        assertTrue(ShellNavigation.isRoot("https://localkart.store/?from=checkout"));
        assertFalse(ShellNavigation.isRoot("https://localkart.store/seller"));
        assertFalse(ShellNavigation.isRoot("https://api.localkart.store/"));
        assertEquals(ShellNavigation.BackAction.EXIT, ShellNavigation.backAction("https://localkart.store/", true));
        assertEquals(ShellNavigation.BackAction.HISTORY, ShellNavigation.backAction("https://localkart.store/seller", true));
        assertEquals(ShellNavigation.BackAction.ROOT, ShellNavigation.backAction("https://localkart.store/seller", false));
        assertEquals(ShellNavigation.BackAction.ROOT, ShellNavigation.backAction("https://api.localkart.store/", false));
        assertEquals(ShellNavigation.BackAction.EXIT, ShellNavigation.backAction(null, false));
    }

    @Test public void popupRelativeUrlsResolveAgainstTheCurrentPage() {
        assertEquals("https://localkart.store/seller/orders", ShellNavigation.resolve("https://localkart.store/seller/products", "/seller/orders"));
        assertEquals("https://localkart.store/seller/orders", ShellNavigation.resolve("https://localkart.store/seller/products", "orders"));
        assertEquals("https://localkart.store/seller/products?page=2", ShellNavigation.resolve("https://localkart.store/seller/products", "?page=2"));
        assertEquals("https://example.com/path", ShellNavigation.resolve("https://localkart.store/", "//example.com/path"));
        assertEquals("https://localkart.store/seller", ShellNavigation.resolve(null, "/seller"));
    }

    @Test public void geolocationOnlyTrustsExactHttpsOrigins() {
        assertTrue(ShellNavigation.isTrustedOrigin("https://localkart.store"));
        assertTrue(ShellNavigation.isTrustedOrigin("https://localkart.store/"));
        assertTrue(ShellNavigation.isTrustedOrigin("https://LOCALKART.STORE:443/"));
        assertTrue(ShellNavigation.isTrustedOrigin("https://api.localkart.store"));
        assertFalse(ShellNavigation.isTrustedOrigin("https://www.localkart.store"));
        assertFalse(ShellNavigation.isTrustedOrigin("http://localkart.store"));
        assertFalse(ShellNavigation.isTrustedOrigin("https://evil.localkart.store"));
        assertFalse(ShellNavigation.isTrustedOrigin("https://localkart.store:444"));
    }
}
