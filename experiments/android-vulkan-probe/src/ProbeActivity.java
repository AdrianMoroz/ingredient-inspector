package lt.adrianmoroz.vulkanprobe;

import android.app.Activity;
import android.app.ActivityManager;
import android.content.ClipboardManager;
import android.content.ClipData;
import android.os.Bundle;
import android.os.PowerManager;
import android.os.SystemClock;
import android.widget.*;
import android.view.ViewGroup;
import java.io.*;
import java.nio.charset.StandardCharsets;
import java.util.concurrent.TimeUnit;

public final class ProbeActivity extends Activity {
    private static final long TIMEOUT_MS = 15000;
    private static final long MIN_MEMORY = 1024L * 1024 * 1024;
    private final Object gate = new Object();
    private Process child;
    private volatile String stop;
    private volatile boolean destroyed;
    private Button start, cancel, copy;
    private TextView result;
    private ActivityManager memory;
    private PowerManager power;

    @Override public void onCreate(Bundle state) {
        super.onCreate(state);
        memory = getSystemService(ActivityManager.class);
        power = getSystemService(PowerManager.class);
        LinearLayout page = new LinearLayout(this);
        page.setOrientation(LinearLayout.VERTICAL);
        int padding = (int)(16 * getResources().getDisplayMetrics().density);
        page.setPadding(padding, padding, padding, padding);
        TextView title = new TextView(this);
        title.setTextSize(25);
        title.setText("Vulkan capability test");
        page.addView(title);
        TextView note = new TextView(this);
        note.setText("One tiny GPU computation. No OCR model, camera, network or background service. This does not establish GLM compatibility.");
        page.addView(note);
        start = new Button(this); start.setText("Run GPU test");
        start.setOnClickListener(v -> runProbe()); page.addView(start);
        cancel = new Button(this); cancel.setText("Cancel"); cancel.setEnabled(false);
        cancel.setOnClickListener(v -> requestStop("Cancelled")); page.addView(cancel);
        copy = new Button(this); copy.setText("Copy diagnostics"); copy.setEnabled(false);
        copy.setOnClickListener(v -> getSystemService(ClipboardManager.class)
                .setPrimaryClip(ClipData.newPlainText("Vulkan probe", result.getText())));
        page.addView(copy);
        result = new TextView(this);
        result.setTextSize(16); result.setTextIsSelectable(true);
        result.setText("Ready. Run with the app in the foreground.");
        page.addView(result, new LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT));
        ScrollView scroll = new ScrollView(this); scroll.addView(page); setContentView(scroll);
        scroll.setOnApplyWindowInsetsListener((view, insets) -> {
            view.setPadding(insets.getSystemWindowInsetLeft(), insets.getSystemWindowInsetTop(),
                insets.getSystemWindowInsetRight(), insets.getSystemWindowInsetBottom());
            return insets;
        });
        scroll.requestApplyInsets();
    }

    private void requestStop(String reason) {
        synchronized (gate) {
            if (stop == null) stop = reason;
            if (child != null) child.destroyForcibly();
        }
    }

    @Override protected void onStop() {
        requestStop("App left foreground");
        super.onStop();
    }
    @Override protected void onDestroy() {
        destroyed = true;
        requestStop("Activity destroyed");
        super.onDestroy();
    }

    private String guard(ActivityManager.MemoryInfo info, int thermal) {
        if (info.lowMemory || info.availMem < MIN_MEMORY || info.availMem < info.threshold)
            return "Insufficient available system memory";
        if (thermal >= PowerManager.THERMAL_STATUS_MODERATE)
            return "Thermal status moderate or higher";
        return null;
    }

    private void runProbe() {
        synchronized (gate) { stop = null; }
        start.setEnabled(false); cancel.setEnabled(true); copy.setEnabled(false);
        result.setText("Starting isolated GPU test…");
        new Thread(this::performProbe, "vulkan-probe-watchdog").start();
    }

    private void performProbe() {
        long began = SystemClock.elapsedRealtime();
        long minMemory = Long.MAX_VALUE;
        int maxThermal = 0, exit = -1;
        String output = "", failure = null;
        boolean truncated = false, terminated = true;
        File log = null;
        Process process = null;
        try {
            ActivityManager.MemoryInfo info = new ActivityManager.MemoryInfo();
            memory.getMemoryInfo(info);
            int thermal = power.getCurrentThermalStatus();
            minMemory = info.availMem; maxThermal = thermal;
            failure = guard(info, thermal);
            if (failure == null && stop == null) {
                log = File.createTempFile("probe-", ".txt", getCacheDir());
                File exe = new File(getApplicationInfo().nativeLibraryDir, "libvulkanprobe.so");
                synchronized (gate) {
                    if (stop == null) {
                        process = new ProcessBuilder(exe.getAbsolutePath(), Integer.toString(android.os.Process.myPid()))
                                .redirectErrorStream(true).redirectOutput(log).start();
                        child = process;
                    }
                }
                if (process != null) {
                    while (true) {
                        memory.getMemoryInfo(info);
                        thermal = power.getCurrentThermalStatus();
                        minMemory = Math.min(minMemory, info.availMem);
                        maxThermal = Math.max(maxThermal, thermal);
                        String reason = guard(info, thermal);
                        if (reason != null) requestStop(reason);
                        if (SystemClock.elapsedRealtime() - began >= TIMEOUT_MS)
                            requestStop("15 second timeout");
                        if (log.length() > ProbeResult.MAX_BYTES)
                            requestStop("Diagnostic output limit exceeded");
                        if (stop != null || process.waitFor(100, TimeUnit.MILLISECONDS)) break;
                    }
                    if (stop == null) exit = process.exitValue();
                }
            }
        } catch (Exception e) {
            failure = "Probe error: " + e.getClass().getSimpleName();
        } finally {
            if (process != null) {
                if (process.isAlive()) process.destroyForcibly();
                try { terminated = process.waitFor(2000, TimeUnit.MILLISECONDS); }
                catch (InterruptedException e) { Thread.currentThread().interrupt(); terminated = false; }
                if (!terminated) failure = "Worker did not terminate; testing disabled until app is closed";
            }
            synchronized (gate) { if (terminated) child = null; }
            if (log != null) {
                try (FileInputStream in = new FileInputStream(log)) {
                    byte[] bytes = new byte[ProbeResult.MAX_BYTES + 1];
                    int used = 0, read;
                    while (used < bytes.length && (read = in.read(bytes, used, bytes.length - used)) > 0) used += read;
                    truncated = used > ProbeResult.MAX_BYTES;
                    output = new String(bytes, 0, Math.min(used, ProbeResult.MAX_BYTES), StandardCharsets.UTF_8);
                } catch (IOException e) { failure = "Could not read diagnostics"; }
                if (!log.delete()) failure = "Could not remove temporary diagnostic file";
            }
        }
        String reason = failure != null ? failure : stop;
        boolean ok = ProbeResult.passed(exit, output, truncated, reason);
        String report = (ok ? "PASS — 128 GPU results verified" : "INCOMPLETE / FAILED")
            + (reason == null ? "" : "\nReason: " + reason)
            + "\nExit: " + exit + "\nElapsed ms: " + (SystemClock.elapsedRealtime() - began)
            + "\nMinimum available MiB: " + (minMemory == Long.MAX_VALUE ? "unknown" : minMemory / (1024*1024))
            + "\nMaximum sampled thermal status: " + maxThermal
            + (truncated ? "\nOutput truncated" : "") + "\n\n" + output;
        boolean allowRetry = terminated;
        runOnUiThread(() -> {
            if (destroyed) return;
            result.setText(report); start.setEnabled(allowRetry);
            cancel.setEnabled(false); copy.setEnabled(true);
        });
    }
}
