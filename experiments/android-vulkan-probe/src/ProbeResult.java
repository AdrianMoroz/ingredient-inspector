package lt.adrianmoroz.vulkanprobe;

final class ProbeResult {
    static final int MAX_BYTES = 32768;
    static final String PASS = "PROBE_PASS_128";
    private ProbeResult() {}
    static boolean passed(int exit, String output, boolean truncated, String stop) {
        if (exit != 0 || truncated || stop != null || output == null) return false;
        String cleaned = output.trim();
        int lastLine = cleaned.lastIndexOf('\n');
        return cleaned.substring(lastLine + 1).equals(PASS);
    }
}
