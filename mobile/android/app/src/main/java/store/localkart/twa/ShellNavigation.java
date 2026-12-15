package store.localkart.twa;

import java.net.URI;
import java.net.URISyntaxException;
import java.util.Locale;

/** URL policy shared by normal navigation, popups and hardware Back. */
final class ShellNavigation {
    static final String ROOT_URL = "https://localkart.store/";

    enum Target {
        INTERNAL,
        EXTERNAL,
        BLOCK
    }

    enum BackAction { HISTORY, ROOT, EXIT }

    private ShellNavigation() {}

    static Target classify(String value) {
        if (value == null || value.trim().isEmpty()) {
            return Target.BLOCK;
        }
        URI uri = parse(value);
        if (uri == null) {
            return Target.BLOCK;
        }
        String scheme = lower(uri.getScheme());
        if (scheme == null) {
            return Target.INTERNAL; // A relative URL is resolved against the current page.
        }
        if ("about".equals(scheme) || "javascript".equals(scheme) || "file".equals(scheme) || "content".equals(scheme)) {
            return Target.BLOCK;
        }
        if ("data".equals(scheme) || "blob".equals(scheme)) {
            return Target.INTERNAL;
        }
        if ("https".equals(scheme)) {
            if (isAllowedHost(uri.getHost())) {
                if (isProxyPath(uri.getRawPath())) return Target.BLOCK;
                if (uri.getRawUserInfo() == null && (uri.getPort() == -1 || uri.getPort() == 443)) {
                    return Target.INTERNAL;
                }
                return Target.BLOCK;
            }
            return Target.EXTERNAL;
        }
        if ("http".equals(scheme)) {
            // Never send cleartext to either of our hosts, even if a page emits an HTTP link.
            if (isAllowedHost(uri.getHost())) {
                return Target.BLOCK;
            }
            return Target.EXTERNAL;
        }
        return Target.EXTERNAL; // tel:, mailto:, whatsapp:, intent:, market:, geo:, etc.
    }

    static boolean isTrustedOrigin(String value) {
        URI uri = parse(value);
        return uri != null && "https".equals(lower(uri.getScheme())) && uri.getRawUserInfo() == null
            && isAllowedHost(uri.getHost()) && (uri.getPort() == -1 || uri.getPort() == 443);
    }

    static boolean isRoot(String value) {
        URI uri = parse(value);
        if (uri == null || !isTrustedOrigin(value) || !"localkart.store".equals(lower(uri.getHost()))) {
            return false;
        }
        String path = uri.getRawPath();
        return path == null || path.isEmpty() || "/".equals(path);
    }

    static BackAction backAction(String current, boolean canGoBack) {
        if (isRoot(current)) return BackAction.EXIT;
        if (canGoBack) return BackAction.HISTORY;
        if (isTrustedOrigin(current)) return BackAction.ROOT;
        return BackAction.EXIT;
    }

    static String resolve(String base, String value) {
        if (value == null || value.trim().isEmpty()) {
            return value;
        }
        URI uri = parse(value);
        if (uri == null) return value;
        if (uri.isAbsolute()) return uri.toString();
        URI baseUri = parse(base);
        if (baseUri == null || !baseUri.isAbsolute()) {
            baseUri = parse(ROOT_URL);
        }
        if (value.startsWith("//")) {
            return baseUri.getScheme() + ":" + value;
        }
        if (value.startsWith("?")) {
            String baseValue = baseUri.toString();
            int end = baseValue.indexOf('#');
            if (end >= 0) baseValue = baseValue.substring(0, end);
            end = baseValue.indexOf('?');
            if (end >= 0) baseValue = baseValue.substring(0, end);
            return baseValue + uri.toString();
        }
        if (value.startsWith("#")) {
            String baseValue = baseUri.toString();
            int end = baseValue.indexOf('#');
            if (end >= 0) baseValue = baseValue.substring(0, end);
            return baseValue + uri.toString();
        }
        return baseUri.resolve(uri).toString();
    }

    /** Converts a WhatsApp share link to its native deep link; normal website links remain unchanged. */
    static String whatsappDeepLink(String value) {
        URI uri = parse(value);
        if (uri == null || !"https".equals(lower(uri.getScheme())) || uri.getRawUserInfo() != null) {
            return null;
        }
        String host = lower(uri.getHost());
        String path = uri.getPath();
        if (path == null) path = "";
        String query = uri.getRawQuery();
        if ("api.whatsapp.com".equals(host) && "/send".equals(path.replaceAll("/$", ""))) {
            return "whatsapp://send" + (query == null || query.isEmpty() ? "" : "?" + query);
        }
        if (!"wa.me".equals(host) && !"www.wa.me".equals(host)) {
            return null;
        }
        String phone = path.replaceAll("^/+|/+$", "");
        if (!phone.isEmpty() && !phone.matches("\\+?[0-9]+")) {
            return null;
        }
        if (phone.startsWith("+")) phone = phone.substring(1);
        if (query != null && query.matches("(?i)(^|.*&)phone=[^&]*(&.*|$)")) {
            return "whatsapp://send?" + query;
        }
        if (phone.isEmpty()) {
            return "whatsapp://send" + (query == null || query.isEmpty() ? "" : "?" + query);
        }
        return "whatsapp://send?phone=" + phone + (query == null || query.isEmpty() ? "" : "&" + query);
    }

    private static boolean isAllowedHost(String host) {
        String normalized = lower(host);
        return "localkart.store".equals(normalized) || "api.localkart.store".equals(normalized);
    }

    private static boolean isProxyPath(String path) {
        return path != null && (path.startsWith("/_capacitor_file_") || path.startsWith("/_capacitor_content_")
            || path.startsWith("/_capacitor_http_interceptor_") || path.startsWith("/_capacitor_https_interceptor_"));
    }

    private static URI parse(String value) {
        if (value == null || value.trim().isEmpty()) return null;
        try {
            return new URI(value.trim().replace(" ", "%20"));
        } catch (URISyntaxException ignored) {
            return null;
        }
    }

    private static String lower(String value) {
        return value == null ? null : value.toLowerCase(Locale.ROOT);
    }
}
