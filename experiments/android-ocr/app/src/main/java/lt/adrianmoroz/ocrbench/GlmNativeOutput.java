package lt.adrianmoroz.ocrbench;

import java.io.*;
import java.nio.charset.StandardCharsets;

/** Bounded native output and fail-closed completion policy, independent of Android. */
final class GlmNativeOutput {
    static final long MAX_BYTES = 262144L;

    /** Read no more than the existing output budget even if the worker writes concurrently. */
    static String read(File file) throws IOException {
        if (!file.isFile()) return "";
        ByteArrayOutputStream data = new ByteArrayOutputStream();
        try (InputStream input = new FileInputStream(file)) {
            byte[] buffer = new byte[8192];
            int n;
            while ((n = input.read(buffer)) != -1) {
                if (data.size() + n > MAX_BYTES) throw new IOException("Native output exceeded safety limit");
                data.write(buffer, 0, n);
            }
        }
        return new String(data.toByteArray(), StandardCharsets.UTF_8);
    }

    static final class Completion {
        final boolean complete;
        final String reason;
        Completion(boolean complete, String reason) {
            this.complete = complete;
            this.reason = reason;
        }
    }

    static Completion classify(int code, String raw, GlmProfile.NativeProgress progress, GlmProfile profile) {
        boolean complete = code == 0 && !raw.trim().isEmpty() && progress.doneMs >= 0
            && progress.effectiveVisionThreads == profile.visionThreads && progress.confirmsBackend(profile);
        String reason = complete ? "Completed" : progress.vulkanUnavailable
            ? "Vulkan device unavailable; select CPU to retry" : code != 0
            ? "Native exit " + code + " (" + progress.stage + ")"
            : progress.effectiveVisionThreads != profile.visionThreads
                ? "Native vision thread setting not confirmed"
                : !progress.confirmsBackend(profile) ? "Native vision backend not confirmed"
                : "Empty or incomplete native result";
        return new Completion(complete, reason);
    }
}
