package lt.adrianmoroz.ocrbench;

import java.util.List;

public final class GlmProfileTest {
    private static void check(boolean ok) {
        if (!ok) throw new AssertionError("GLM profile regression");
    }
    private static void reject(String t, String vt, String bt, String seconds, String batch, String flash) {
        try {
            new GlmProfile(t, vt, bt, seconds, batch, flash);
            throw new AssertionError("Unsafe profile accepted");
        } catch (IllegalArgumentException expected) {}
    }
    public static void main(String[] args) {
        GlmProfile standard = new GlmProfile("4", "4", "4", "180", "Default", "auto");
        List<String> options = standard.options();
        check(options.containsAll(List.of("4096", "1024", "-ngl", "0", "--no-mmproj-offload")));
        check(!options.contains("-b") && !options.contains("-ub"));
        check(!standard.timedOut(179999) && standard.timedOut(180000));
        GlmProfile gpu = new GlmProfile("4", "8", "4", "180", "Default", "auto", GlmProfile.VULKAN);
        check(gpu.vulkan() && gpu.workerName().equals("libocrcli_vulkan.so"));
        check(!standard.vulkan() && standard.workerName().equals("libocrcli.so"));
        check(gpu.options().containsAll(List.of("--device", "none", "-ngl", "0", "--no-kv-offload", "--no-op-offload")));
        check(!standard.options().contains("--device"));
        try {
            new GlmProfile("4", "8", "4", "180", "Default", "auto", "anything");
            throw new AssertionError("Invalid backend accepted");
        } catch (IllegalArgumentException expected) {}
        GlmProfile.NativeProgress backend = new GlmProfile.NativeProgress();
        check(backend.confirmsBackend(standard) && !backend.confirmsBackend(gpu));
        backend.parse("OCR_LAB vision_vulkan 15 0\n");
        check(backend.confirmsBackend(gpu) && !backend.confirmsBackend(standard));
        check(backend.report().contains("Vulkan vision initialized=true"));
        backend.parse("OCR_LAB vulkan_unavailable 20 0\n");
        check(!backend.confirmsBackend(gpu) && !backend.confirmsBackend(standard));

        GlmProfile tuned = new GlmProfile("4", "8", "6", "900", "256", "off");
        options = tuned.options();
        check(options.get(options.indexOf("-t") + 1).equals("4") && tuned.visionThreads == 8);
        check(options.get(options.indexOf("-tb") + 1).equals("6"));
        check(options.get(options.indexOf("-b") + 1).equals("256"));
        check(options.get(options.indexOf("-ub") + 1).equals("256"));
        check(!tuned.timedOut(899999) && tuned.timedOut(900000));
        reject("99", "4", "4", "180", "Default", "auto");
        reject("4", "4", "0", "180", "Default", "auto");
        reject("4", "4", "4", "0", "Default", "auto");
        reject("4", "4", "4", "180", "4096", "auto");
        reject("4", "4", "4", "180", "Default", "bad");
        reject("4", "99", "4", "180", "Default", "auto");
        GlmProfile.NativeProgress p = new GlmProfile.NativeProgress();
        p.parse("OCR_LAB load 20 0\nOCR_LAB vision_threads 30 8\nOCR_LAB media 120 0\nOCR_LAB prefill 180 0\n"
            + "OCR_LAB vision 200 0\nOCR_LAB generate 450 0\nOCR_LAB first_token 500 1\n"
            + "unexpected log Geraniol /a/private/path\nOCR_LAB tokens 600 16\n"
            + "OCR_LAB done 650 20\nOCR_LAB tokens 700 9999\n");
        check(p.loadMs == 20 && p.firstTokenMs == 500 && p.tokens == 20 && p.doneMs == 650 && p.effectiveVisionThreads == 8);
        check(p.report().contains("100.00") && !p.report().contains("Geraniol") && !p.report().contains("/a/private/path"));
        p = new GlmProfile.NativeProgress();
        p.parse("OCR_LAB generate 100 0\nOCR_LAB truncated 400 1024\n");
        check(p.doneMs == -1 && p.tokens == 1024 && p.stage.contains("limit"));
        long m = GlmProfile.ResourceSnapshot.MIB;
        GlmProfile.ResourceSnapshot boundary = new GlmProfile.ResourceSnapshot(4096*m, 16384*m, 512*m, false, 0);
        check(!boundary.stopsForMemory(true) && !boundary.stopsForMemory(false));
        GlmProfile.ResourceSnapshot lower = new GlmProfile.ResourceSnapshot(4096*m - 1, 16384*m, 512*m, false, 0);
        check(lower.stopsForMemory(true) && !lower.stopsForMemory(false));
        GlmProfile.ResourceSnapshot runtime = new GlmProfile.ResourceSnapshot(1024*m - 1, 16384*m, 512*m, false, 1);
        check(runtime.stopsForMemory(false) && runtime.report(false).contains("required MiB=1024"));
        GlmProfile.ResourceSnapshot low = new GlmProfile.ResourceSnapshot(8192*m, 16384*m, 512*m, true, 0);
        check(low.stopsForMemory(true) && low.stopsForMemory(false) && low.report(true).contains("Android lowMemory=true"));
        System.out.println("GLM profile, resource watchdog and marker regression tests passed.");
    }
}
