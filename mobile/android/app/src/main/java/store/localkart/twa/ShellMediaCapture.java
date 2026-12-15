package store.localkart.twa;

/** Pure policy for native capture results; no Android runtime required in unit tests. */
final class ShellMediaCapture {
    enum Result { OUTPUT, RETURNED_URI, NONE }

    private ShellMediaCapture() {}

    static Result result(int resultCode, boolean outputHasData, boolean returnedUri) {
        if (resultCode != -1) return Result.NONE; // Activity.RESULT_OK
        if (outputHasData) return Result.OUTPUT;
        return returnedUri ? Result.RETURNED_URI : Result.NONE;
    }

    static String filenamePrefix(boolean video) { return video ? "localkart-video-" : "localkart-photo-"; }
    static String filenameExtension(boolean video) { return video ? ".mp4" : ".jpg"; }
}
