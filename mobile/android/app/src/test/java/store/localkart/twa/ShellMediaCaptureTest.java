package store.localkart.twa;

import static org.junit.Assert.assertEquals;

import org.junit.Test;

public class ShellMediaCaptureTest {
    @Test public void nonEmptyOutputIsPreferredOverReturnedUri() {
        assertEquals(ShellMediaCapture.Result.OUTPUT, ShellMediaCapture.result(-1, true, true));
        assertEquals(ShellMediaCapture.Result.OUTPUT, ShellMediaCapture.result(-1, true, false));
    }

    @Test public void returnedUriIsUsedOnlyWhenOutputIsEmpty() {
        assertEquals(ShellMediaCapture.Result.RETURNED_URI, ShellMediaCapture.result(-1, false, true));
    }

    @Test public void nullDataOrCancelledResultNeverCrashesOrReturnsAnEmptyFile() {
        assertEquals(ShellMediaCapture.Result.NONE, ShellMediaCapture.result(-1, false, false));
        assertEquals(ShellMediaCapture.Result.NONE, ShellMediaCapture.result(0, true, true));
    }

    @Test public void photoAndVideoHaveDistinctSafeExtensions() {
        assertEquals("localkart-photo-", ShellMediaCapture.filenamePrefix(false));
        assertEquals(".jpg", ShellMediaCapture.filenameExtension(false));
        assertEquals("localkart-video-", ShellMediaCapture.filenamePrefix(true));
        assertEquals(".mp4", ShellMediaCapture.filenameExtension(true));
    }
}
