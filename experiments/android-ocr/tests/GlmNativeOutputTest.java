package lt.adrianmoroz.ocrbench;

import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;

public final class GlmNativeOutputTest {
    private static void check(boolean ok) {
        if (!ok) throw new AssertionError("GLM native output regression");
    }

    private static GlmProfile.NativeProgress progress(String markers) {
        GlmProfile.NativeProgress result = new GlmProfile.NativeProgress();
        result.parse(markers);
        return result;
    }

    private static void expect(GlmProfile profile, int exit, String raw, String markers,
                               boolean complete, String reason) {
        GlmNativeOutput.Completion result = GlmNativeOutput.classify(exit, raw, progress(markers), profile);
        check(result.complete == complete && result.reason.equals(reason));
    }

    private static void testCompletion() {
        GlmProfile cpu = new GlmProfile("4", "8", "4", "180", "Default", "auto");
        GlmProfile gpu = new GlmProfile("4", "8", "4", "180", "Default", "auto", GlmProfile.VULKAN);
        String threads = "OCR_LAB vision_threads 10 8\n";
        String done = "OCR_LAB done 100 2\n";
        String initialized = "OCR_LAB vision_vulkan 15 0\n";
        expect(cpu, 0, "Geraniol", threads + done, true, "Completed");
        expect(cpu, 0, "Geraniol", threads, false, "Empty or incomplete native result");
        expect(cpu, 0, "  ", threads + done, false, "Empty or incomplete native result");
        expect(cpu, 1, "Geraniol", threads + done, false, "Native exit 1 (Finishing native worker)");
        expect(cpu, 0, "Geraniol", "OCR_LAB vision_threads 10 4\n" + done,
            false, "Native vision thread setting not confirmed");
        expect(gpu, 0, "Geraniol", threads + initialized + done, true, "Completed");
        expect(gpu, 0, "Geraniol", threads + done, false, "Native vision backend not confirmed");
        expect(cpu, 0, "Geraniol", threads + initialized + done, false, "Native vision backend not confirmed");
        expect(gpu, 3, "", "OCR_LAB vulkan_unavailable 5 0\n",
            false, "Vulkan device unavailable; select CPU to retry");
        expect(gpu, 1, "Geraniol", threads + initialized + "OCR_LAB truncated 100 1024\n",
            false, "Native exit 1 (Output token limit reached)");
    }

    private static void testReadBudget() throws IOException {
        Path directory = Files.createTempDirectory("glm-output-test");
        Path file = directory.resolve("stdout");
        try {
            check(GlmNativeOutput.read(file.toFile()).isEmpty());
            Files.write(file, new byte[0]);
            check(GlmNativeOutput.read(file.toFile()).isEmpty());
            String raw = "Sudėtis: žolelės\nLinalool\n";
            Files.write(file, raw.getBytes(StandardCharsets.UTF_8));
            check(GlmNativeOutput.read(file.toFile()).equals(raw));
            Files.write(file, new byte[(int)GlmNativeOutput.MAX_BYTES]);
            check(GlmNativeOutput.read(file.toFile()).length() == GlmNativeOutput.MAX_BYTES);
            Files.write(file, new byte[(int)GlmNativeOutput.MAX_BYTES + 1]);
            try {
                GlmNativeOutput.read(file.toFile());
                throw new AssertionError("Over-budget native output accepted");
            } catch (IOException expected) {
                check(expected.getMessage().equals("Native output exceeded safety limit"));
            }
        } finally {
            Files.deleteIfExists(file);
            Files.deleteIfExists(directory);
        }
    }

    public static void main(String[] args) throws IOException {
        testCompletion();
        testReadBudget();
        System.out.println("GLM native output regression tests passed.");
    }
}
