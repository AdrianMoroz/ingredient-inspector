package lt.adrianmoroz.ocrbench;

import java.util.ArrayList;
import java.util.Arrays;
import java.util.List;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/** Bounded settings and metadata-only diagnostics; deliberately independent of Android. */
final class GlmProfile {
    static final String[] THREADS = {"2", "4", "6", "8"};
    static final String[] TIMEOUTS = {"180", "300", "600", "900"};
    static final String[] BATCHES = {"Default", "128", "256", "512", "1024"};
    static final String[] FLASH = {"auto", "off", "on"};
    final int threads, visionThreads, batchThreads, timeoutSeconds;
    static final String CPU = "CPU", VULKAN = "Vulkan";
    static final String[] BACKENDS = {CPU, VULKAN};
    final String batch, flash, backend;
    GlmProfile(String threads, String visionThreads, String batchThreads, String timeout, String batch, String flash) {
        this(threads, visionThreads, batchThreads, timeout, batch, flash, CPU);
    }
    GlmProfile(String threads, String visionThreads, String batchThreads, String timeout, String batch, String flash, String backend) {
        this.backend = allowed(backend, BACKENDS);
        this.threads = Integer.parseInt(allowed(threads, THREADS));
        this.visionThreads = Integer.parseInt(allowed(visionThreads, THREADS));
        this.batchThreads = Integer.parseInt(allowed(batchThreads, THREADS));
        this.timeoutSeconds = Integer.parseInt(allowed(timeout, TIMEOUTS));
        this.batch = allowed(batch, BATCHES);
        this.flash = allowed(flash, FLASH);
    }
    private static String allowed(String value, String[] choices) {
        if (!Arrays.asList(choices).contains(value)) throw new IllegalArgumentException("Invalid GLM setting");
        return value;
    }
    List<String> options() {
        List<String> args = new ArrayList<>(Arrays.asList("-c", "4096", "-n", "1024",
            "-t", Integer.toString(threads), "-tb", Integer.toString(batchThreads),
            "-ngl", "0", "--no-mmproj-offload", "--temp", "0", "-fa", flash, "--log-disable"));
        // Vulkan worker explicitly selects only a projector device after registry initialization.
        if (vulkan()) args.addAll(Arrays.asList("--device", "none", "--no-kv-offload", "--no-op-offload"));
        if (!batch.equals("Default")) args.addAll(Arrays.asList("-b", batch, "-ub", batch));
        return args;
    }
    boolean vulkan() { return backend.equals(VULKAN); }
    String workerName() { return vulkan() ? "libocrcli_vulkan.so" : "libocrcli.so"; }
    String description() {
        return (vulkan() ? "Vulkan requested (vision only; CPU text), " : "CPU, ") + threads + " generation threads, " + visionThreads + " vision threads, " + batchThreads + " batch threads, batch=" + batch
            + ", flash attention=" + flash + ", timeout=" + timeoutSeconds + "s";
    }
    boolean timedOut(long elapsedMs) { return elapsedMs >= timeoutSeconds * 1000L; }

    /** Snapshot taken at the actual watchdog decision; never inferred from post-cleanup memory. */
    static final class ResourceSnapshot {
        static final long MIB = 1024L * 1024L;
        final long available, total, osThreshold;
        final boolean lowMemory;
        final int thermal;
        ResourceSnapshot(long available, long total, long osThreshold, boolean lowMemory, int thermal) {
            this.available = available;
            this.total = total;
            this.osThreshold = osThreshold;
            this.lowMemory = lowMemory;
            this.thermal = thermal;
        }
        long required(boolean initial) { return (initial ? 4096L : 1024L) * MIB; }
        boolean stopsForMemory(boolean initial) { return lowMemory || available < required(initial); }
        String report(boolean initial) {
            return "guard=" + (initial ? "preflight" : "native runtime")
                + "; available MiB=" + available / MIB + "; required MiB=" + required(initial) / MIB
                + "; total system MiB=" + total / MIB + "; Android lowMemory=" + lowMemory
                + "; Android low-memory threshold MiB=" + osThreshold / MIB + "; thermal=" + thermal;
        }
    }

    /** Accept only our fixed native markers, never arbitrary stderr or ingredient text. */
    static final class NativeProgress {
        private static final Pattern MARKER = Pattern.compile("^OCR_LAB (load|media|prefill|vision|decode|generate|first_token|tokens|done|truncated|interrupted|vision_threads|vision_vulkan|vulkan_unavailable) ([0-9]{1,9}) ([0-9]{1,4})$");
        String stage = "Starting native worker";
        long firstTokenMs = -1, loadMs = -1, mediaMs = -1, prefillMs = -1, visionMs = -1, decodeMs = -1, generationMs = -1, doneMs = -1;
        int tokens, effectiveVisionThreads = -1;
        boolean vulkanInitialized, vulkanUnavailable;
        boolean confirmsBackend(GlmProfile profile) {
            return !vulkanUnavailable && vulkanInitialized == profile.vulkan();
        }
        void parse(String stderr) {
            for (String line : stderr.split("\\r?\\n")) {
                Matcher match = MARKER.matcher(line);
                if (!match.matches()) continue;
                long ms = Long.parseLong(match.group(2));
                int count = Integer.parseInt(match.group(3));
                if (count > 1024) continue;
                if (match.group(1).equals("vision_threads")) {
                    if (count >= 2 && count <= 8 && count % 2 == 0) effectiveVisionThreads = count;
                    continue;
                }
                tokens = Math.max(tokens, count);
                switch (match.group(1)) {
                    case "vision_vulkan": vulkanInitialized = true; break;
                    case "vulkan_unavailable": vulkanUnavailable = true; stage = "Vulkan device unavailable"; break;
                    case "load": stage = "Loading model and vision encoder"; loadMs = ms; break;
                    case "media": stage = "Decoding input image"; mediaMs = ms; break;
                    case "prefill": stage = "Processing image and prompt"; prefillMs = ms; break;
                    case "vision": stage = "Vision encoding"; if (visionMs < 0) visionMs = ms; break;
                    case "decode": stage = "Prompt prefill"; if (decodeMs < 0) decodeMs = ms; break;
                    case "generate": stage = "Generating transcription"; generationMs = ms; break;
                    case "first_token": firstTokenMs = ms; break;
                    case "tokens": break;
                    case "truncated": stage = "Output token limit reached"; break;
                    case "interrupted": stage = "Native inference interrupted"; break;
                    case "done": doneMs = ms; stage = "Finishing native worker"; break;
                    default: break;
                }
            }
        }
        String report() {
            return "native stage=" + stage + "\nmodel load start ms=" + loadMs
                + "\nimage decode start ms=" + mediaMs + "\nprefill start ms=" + prefillMs
                + "\nfirst vision encoding start ms=" + visionMs + "\nfirst media decode start ms=" + decodeMs
                + "\ngeneration start ms=" + generationMs + "\nfirst token ms=" + firstTokenMs
                + "\neffective vision threads=" + effectiveVisionThreads
                + "\nVulkan vision initialized=" + vulkanInitialized + "; unavailable=" + vulkanUnavailable
                + "\nnative complete ms=" + doneMs + "\nemitted tokens=" + tokens
                + (doneMs > generationMs && generationMs >= 0
                    ? "\ngeneration tokens/s=" + String.format(java.util.Locale.ROOT, "%.2f", tokens * 1000.0 / (doneMs - generationMs)) : "");
        }
    }
}
