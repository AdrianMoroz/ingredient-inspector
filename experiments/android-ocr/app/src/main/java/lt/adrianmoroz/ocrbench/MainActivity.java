package lt.adrianmoroz.ocrbench;

import android.app.Activity;
import android.app.ActivityManager;
import android.content.Intent;
import android.graphics.Bitmap;
import android.graphics.ImageDecoder;
import android.graphics.RectF;
import android.net.Uri;
import android.os.Bundle;
import android.os.PowerManager;
import android.os.SystemClock;
import android.view.WindowManager;
import android.widget.*;
import java.io.*;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.StandardCopyOption;
import java.util.ArrayList;
import java.util.List;
import java.util.concurrent.Executors;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.TimeUnit;

public class MainActivity extends Activity {
    private static final String MODEL_HASH = "45bc244a6446aff850521dc41f18bc8d7105ad5f0c2c8c28af04e7cc4f4d50b1";
    private static final String VISION_HASH = "9c4b58e33e316ed142eb5dcb41abec3844d3e6e5dc361ffb782c3fa9d175141f";
    private static final long MODEL_MAX = 1_100_000_000L, VISION_MAX = 600_000_000L;
    private static final long OUTPUT_MAX = 262144L;
    private static final int PHOTO = 1, MODEL = 2, VISION = 3, EXPORT = 4;
    private static final long MIB = ModelFiles.MIB;
    private final ExecutorService worker = Executors.newSingleThreadExecutor();
    private final List<Button> actions = new ArrayList<>();
    private TextView status, models, mlResult, glmResult, glmDiagnostics;
    private Spinner glmThreads, glmBatchThreads, glmTimeout, glmBatch, glmFlash;
    private Button exportDiagnostics;
    private String lastDiagnostics = "";
    private CropPreview preview;
    private Button resetCrop, review;
    private FieldNotes notes;
    private String completed = "";

    @Override public void onBackPressed() {
        if (busy) { requestCancel(); return; }
        if (notes == null || !notes.back()) super.onBackPressed();
    }

    private void setReading(String value) {
        completed = value;
        review.setVisibility(value.trim().isEmpty() ? android.view.View.GONE : android.view.View.VISIBLE);
    }

    private TextView cropStatus;
    private Button cancel, ml, mlDetail, mlCompare, glm;
    private Bitmap bitmap;
    private Bitmap detailBitmap;
    private RectF selectedCrop;
    private static final int ML_MAX_EDGE = 4096;
    private static final long ML_MAX_PIXELS = 8_000_000L;
    private File image, model, projector, session;
    private volatile Process child;
    private volatile boolean cancelled, destroyed;
    private volatile String cancelReason = "Cancelled";
    private boolean busy = false;
    private static boolean startupCleaned;
    private static final java.util.concurrent.atomic.AtomicBoolean ACTIVE_JOB = new java.util.concurrent.atomic.AtomicBoolean();

    @Override public void onCreate(Bundle b) {
        super.onCreate(b);
        model = new File(getFilesDir(), "glm-q8.gguf");
        projector = new File(getFilesDir(), "glm-vision-q8.gguf");
        if (!startupCleaned) {
            startupCleaned = true;
            // Only our own transient files, never user originals. Run once per process.
            for (String name : new String[]{"input.png", "glm.stdout", "glm.stderr"})
                new File(getCacheDir(), name).delete();
            File[] partial = getFilesDir().listFiles((dir, name) ->
                (name.startsWith("glm-q8.gguf") || name.startsWith("glm-vision-q8.gguf")) && name.endsWith(".partial"));
            if (partial != null) for (File f : partial) f.delete();
            File[] old = getCacheDir().listFiles((dir, name) -> name.startsWith("ocr-session-"));
            if (old != null) for (File f : old) clearSession(f);
        }
        try {
            session = Files.createTempDirectory(getCacheDir().toPath(), "ocr-session-").toFile();
        } catch (IOException e) {
            finish();
            return;
        }
        image = new File(session, "input.png");
        ScrollView scroll = new ScrollView(this);
        LinearLayout layout = new LinearLayout(this);
        layout.setOrientation(LinearLayout.VERTICAL);
        InspectorStyle.page(layout);
        scroll.setBackgroundColor(InspectorStyle.PAPER);
        scroll.addView(layout);
        scroll.setOnApplyWindowInsetsListener((v, insets) -> {
            scroll.setPadding(insets.getSystemWindowInsetLeft(), insets.getSystemWindowInsetTop(),
                insets.getSystemWindowInsetRight(), insets.getSystemWindowInsetBottom());
            return insets;
        });
        setContentView(scroll);
        notes = new FieldNotes(this, scroll, layout, () -> {
            if (MlEngine.isProcessing()) {
                Toast.makeText(this, "ML Kit is still stopping. Try again shortly.", Toast.LENGTH_SHORT).show();
                return;
            }
            startActivity(new Intent(this, BarcodeActivity.class));
        });
        button(layout, "← Home", () -> notes.home());
        TextView title = label(layout, "Frame the list");
        title.setTextSize(34);
        title.setTypeface(android.graphics.Typeface.DEFAULT_BOLD);
        title.setAccessibilityHeading(true);
        label(layout, "Research only. No allergy safety verdict. " +
            (MlEngine.available() ? "Google ML Kit may collect metrics; test in airplane mode." : "Offline edition; no Google ML Kit."));
        status = label(layout, "Select an ingredient photograph.");
        status.setAccessibilityLiveRegion(android.view.View.ACCESSIBILITY_LIVE_REGION_POLITE);
        InspectorStyle.style(button(layout, "Select photo", () -> pick(PHOTO, "image/*")), InspectorStyle.INK);
        review = button(layout, "Review text and check ingredients", () -> notes.editor(completed, notes::openLab));
        InspectorStyle.style(review, InspectorStyle.TINT);
        setReading("");
        button(layout, "Clear photo and results", () -> clearPhoto());
        cropStatus = label(layout, "Whole photo selected. Drag a box for either OCR engine; include the final ingredient line.");
        preview = new CropPreview(this, this::cropChanged);
        layout.addView(preview, new LinearLayout.LayoutParams(
            LinearLayout.LayoutParams.MATCH_PARENT, (int) (300 * getResources().getDisplayMetrics().density)));
        resetCrop = button(layout, "Use whole photo", () -> preview.resetCrop());
        label(layout, "Ingredient OCR Lab").setTextSize(23);
        models = label(layout, "");
        button(layout, "Import GLM-OCR Q8 model", () -> pick(MODEL, "*/*"));
        button(layout, "Import GLM-OCR Q8 vision file", () -> pick(VISION, "*/*"));
        button(layout, "Delete local models", () -> {
            boolean ok = (!model.exists() || model.delete()) & (!projector.exists() || projector.delete());
            status.setText(ok ? "Models removed." : "Could not remove all models.");
            refresh();
        });
        if (MlEngine.available()) {
            ml = button(layout, "Run Google ML Kit (fast)", () -> {
                setReading("");
                mlResult.setText("ML Kit: running");
                start("Running ML Kit…", this::runMl);
            });
            mlDetail = button(layout, "Run ML Kit (high detail)", () -> {
                setReading("");
                mlResult.setText("ML Kit: running");
                start("Reading high-detail image…", () -> runMl(true, false));
            });
            mlCompare = button(layout, "Compare ML Kit (high detail + contrast + sharpen)", () -> {
                setReading("");
                mlResult.setText("ML Kit: running");
                start("Comparing original and enhanced image…", this::runMlComparison);
            });
        }
        label(layout, "GLM performance lab (experimental, CPU only; unchanged Q8 model)");
        glmThreads = setting(layout, "Generation / vision threads", GlmProfile.THREADS, 1);
        glmBatchThreads = setting(layout, "Prompt batch threads", GlmProfile.THREADS, 1);
        glmTimeout = setting(layout, "Native inference timeout (seconds)", GlmProfile.TIMEOUTS, 0);
        glmBatch = setting(layout, "Batch / microbatch tokens", GlmProfile.BATCHES, 0);
        glmFlash = setting(layout, "Flash Attention (experimental)", GlmProfile.FLASH, 0);
        label(layout, "Longer runs still stop for low memory, thermal throttling or backgrounding. Compare the same photo and verify every ingredient.");
        glm = button(layout, "Run GLM-OCR Q8 (selected region or whole photo)", () -> {
            GlmProfile profile = new GlmProfile(choice(glmThreads), choice(glmBatchThreads),
                choice(glmTimeout), choice(glmBatch), choice(glmFlash));
            setReading("");
            glmResult.setText("GLM-OCR: running");
            lastDiagnostics = "";
            glmDiagnostics.setText("Starting benchmark…");
            start("Checking model integrity and available resources…", () -> runGlm(profile));
        });
        exportDiagnostics = button(layout, "Save last GLM diagnostics (no label text)", () -> {
            if (lastDiagnostics.isEmpty()) return;
            Intent i = new Intent(Intent.ACTION_CREATE_DOCUMENT);
            i.addCategory(Intent.CATEGORY_OPENABLE);
            i.putExtra(Intent.EXTRA_LOCAL_ONLY, true);
            i.setType("text/plain");
            i.putExtra(Intent.EXTRA_TITLE, "glm-benchmark.txt");
            startActivityForResult(i, EXPORT);
        });
        cancel = new Button(this);
        InspectorStyle.style(cancel, InspectorStyle.PAPER);
        cancel.setText("Cancel current task");
        cancel.setEnabled(false);
        cancel.setOnClickListener(v -> requestCancel());
        layout.addView(cancel);
        mlResult = label(layout, MlEngine.available() ? "ML Kit: not run" : "");
        mlResult.setTextIsSelectable(true);
        glmResult = label(layout, "GLM-OCR: not run");
        glmResult.setTextIsSelectable(true);
        glmDiagnostics = label(layout, "No GLM diagnostics yet.");
        glmDiagnostics.setTextIsSelectable(true);
        refresh();
    }
    private static void clearSession(File dir) {
        // No recursive traversal or following arbitrary paths.
        if (dir == null || !dir.isDirectory()) return;
        for (String name : new String[]{"input.png", "input.partial", "glm.stdout", "glm.stderr", "glm-crop.png"}) new File(dir, name).delete();
        dir.delete();
    }
    private void clearPhoto() {
        setReading("");
        preview.setPhoto(null);
        bitmap = null;
        detailBitmap = null;
        selectedCrop = null;
        cropStatus.setText("Whole photo selected. Drag a box for either OCR engine; include the final ingredient line.");
        image.delete();
        mlResult.setText(MlEngine.available() ? "ML Kit: not run" : "");
        glmResult.setText("GLM-OCR: not run");
        lastDiagnostics = "";
        glmDiagnostics.setText("No GLM diagnostics yet.");
        status.setText("Photo cleared.");
        refresh();
    }
    private void cropChanged() {
        setReading("");
        selectedCrop = preview.crop();
        cropStatus.setText(selectedCrop == null ? "Whole photo selected." :
            "Crop selected for both engines. Ensure the entire ingredient list is included.");
        mlResult.setText(MlEngine.available() ? "ML Kit: not run" : "");
        glmResult.setText("GLM-OCR: not run");
        lastDiagnostics = "";
        glmDiagnostics.setText("No GLM diagnostics yet.");
        refresh();
    }
    private Spinner setting(LinearLayout layout, String name, String[] choices, int initial) {
        TextView title = label(layout, name);
        Spinner spinner = new Spinner(this);
        spinner.setId(android.view.View.generateViewId());
        title.setLabelFor(spinner.getId());
        ArrayAdapter<String> adapter = new ArrayAdapter<>(this, android.R.layout.simple_spinner_item, choices);
        adapter.setDropDownViewResource(android.R.layout.simple_spinner_dropdown_item);
        spinner.setAdapter(adapter);
        spinner.setSelection(initial);
        layout.addView(spinner);
        return spinner;
    }
    private static String choice(Spinner spinner) { return spinner.getSelectedItem().toString(); }
    private TextView label(LinearLayout l, String text) {
        TextView t = new TextView(this);
        t.setTextColor(InspectorStyle.INK); t.setText(text); t.setTextSize(17); t.setPadding(0, 12, 0, 12); l.addView(t);
        return t;
    }
    private Button button(LinearLayout l, String text, Runnable task) {
        Button b = new Button(this); b.setText(text); b.setOnClickListener(v -> task.run());
        InspectorStyle.style(b, InspectorStyle.PAPER); l.addView(b); actions.add(b); return b;
    }
    private void refresh() {
        models.setText("Model file: " + (model.isFile() ? "imported" : "missing") +
            "\nVision file: " + (projector.isFile() ? "imported" : "missing"));
        for (Button b : actions) b.setEnabled(!busy);
        if (ml != null) ml.setEnabled(!busy && bitmap != null);
        if (mlDetail != null) mlDetail.setEnabled(!busy && bitmap != null);
        preview.setEnabled(!busy && bitmap != null);
        for (Spinner setting : new Spinner[]{glmThreads, glmBatchThreads, glmTimeout, glmBatch, glmFlash})
            setting.setEnabled(!busy);
        exportDiagnostics.setEnabled(!busy && !lastDiagnostics.isEmpty());
        resetCrop.setEnabled(!busy && selectedCrop != null);
        if (mlCompare != null) mlCompare.setEnabled(!busy && bitmap != null);
        glm.setEnabled(!busy && bitmap != null && image.isFile() && model.isFile() && projector.isFile());
        cancel.setEnabled(busy && !cancelled);
    }
    private void pick(int code, String mime) {
        Intent i = new Intent(Intent.ACTION_OPEN_DOCUMENT);
        i.addCategory(Intent.CATEGORY_OPENABLE);
        i.putExtra(Intent.EXTRA_LOCAL_ONLY, true);
        i.setType(mime);
        startActivityForResult(i, code);
    }
    @Override protected void onActivityResult(int request, int result, Intent data) {
        super.onActivityResult(request, result, data);
        if (result != RESULT_OK || data == null || data.getData() == null || busy) return;
        Uri uri = data.getData();
        if (!"content".equals(uri.getScheme())) { status.setText("Unsupported file source."); return; }
        if (request == EXPORT) {
            String report = lastDiagnostics;
            if (report.isEmpty()) return;
            start("Saving diagnostics…", () -> {
                try (OutputStream out = getContentResolver().openOutputStream(uri, "wt")) {
                    if (out == null) throw new IOException("Cannot open diagnostics destination");
                    out.write(report.getBytes(StandardCharsets.UTF_8));
                }
                ui(() -> status.setText("Diagnostics saved; no photograph or transcription included."));
            });
        } else if (request == PHOTO) {
            clearPhoto();
            start("Preparing photo…", () -> {
                boolean detail = canUseDetail();
                Bitmap original = ImageDecoder.decodeBitmap(ImageDecoder.createSource(getContentResolver(), uri),
                    (decoder, info, source) -> {
                        int w = info.getSize().getWidth(), h = info.getSize().getHeight();
                        if (w <= 0 || h <= 0 || w > 16000 || h > 16000 || (long)w * h > 100_000_000L)
                            throw new IllegalArgumentException("Image dimensions exceed experiment limits");
                        int[] size = ImageLimits.size(w, h, detail ? ML_MAX_EDGE : 2048,
                            detail ? ML_MAX_PIXELS : 2048L * 2048);
                        decoder.setTargetSize(size[0], size[1]);
                        decoder.setAllocator(ImageDecoder.ALLOCATOR_SOFTWARE);
                        decoder.setTargetColorSpace(android.graphics.ColorSpace.get(android.graphics.ColorSpace.Named.SRGB));
                    });
                int[] base = ImageLimits.size(original.getWidth(), original.getHeight(), 2048, 2048L * 2048);
                Bitmap next = Bitmap.createScaledBitmap(original, base[0], base[1], true);
                File tmp = new File(session, "input.partial");
                try {
                    ModelFiles.requireSpace(session, 32 * MIB);
                    try (OutputStream out = new FileOutputStream(tmp)) {
                        if (!next.compress(Bitmap.CompressFormat.PNG, 100, out)) throw new IOException("Image encode failed");
                    }
                    if (cancelled) throw new InterruptedIOException("Cancelled");
                    Files.move(tmp.toPath(), image.toPath(), StandardCopyOption.ATOMIC_MOVE, StandardCopyOption.REPLACE_EXISTING);
                    ui(() -> {
                        if (cancelled) { image.delete(); return; }
                        bitmap = next;
                        detailBitmap = original;
                        preview.setPhoto(next);
                        status.setText("Image ready: " + next.getWidth() + " × " + next.getHeight()
                            + (MlEngine.available() ? " (high detail: " + original.getWidth() + " × " + original.getHeight()
                                + (detail ? ")" : "; memory-limited to fast resolution)") : ""));
                    });
                } finally { tmp.delete(); }
            });
        } else if (request == MODEL || request == VISION) {
            start("Copying and verifying model (may take a while)…", () -> {
                try (InputStream in = getContentResolver().openInputStream(uri)) {
                    if (in == null) throw new IOException("Cannot open selected file");
                    ModelFiles.copyVerified(in, request == MODEL ? model : projector,
                        request == MODEL ? MODEL_HASH : VISION_HASH,
                        request == MODEL ? MODEL_MAX : VISION_MAX, () -> cancelled);
                }
                ui(() -> status.setText("Model verified and imported."));
            });
        }
    }
    @FunctionalInterface interface Job { void run() throws Exception; }
    private void ui(Runnable r) { runOnUiThread(() -> { if (!destroyed) r.run(); }); }
    private void requestCancel() { requestCancel("Cancelled"); }
    private void requestCancel(String reason) {
        if (!busy || cancelled) return;
        cancelReason = reason;
        cancelled = true;
        Process p = child;
        if (p != null) p.destroyForcibly();
        status.setText("Cancelling; waiting for operation to stop…");
        refresh();
    }
    private void start(String message, Job job) {
        if (busy) return;
        if (MlEngine.isProcessing() || !ACTIVE_JOB.compareAndSet(false, true)) {
            status.setText("Previous operation is still stopping; try again shortly.");
            if ("ML Kit: running".contentEquals(mlResult.getText())) mlResult.setText("ML Kit: no completed result");
            if ("GLM-OCR: running".contentEquals(glmResult.getText())) glmResult.setText("GLM-OCR: no completed result");
            return;
        }
        busy = true; cancelReason = "Cancelled"; cancelled = false; status.setText(message); refresh();
        getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
        worker.submit(() -> {
            try { job.run(); }
            catch (Exception e) {
                ui(() -> status.setText(cancelled ? "Cancelled." : "Failed: " + e.getMessage()));
            } catch (OutOfMemoryError e) {
                ui(() -> status.setText("Stopped: insufficient memory. Close other apps or use the PWA."));
            } finally {
                if (destroyed) clearSession(session);
                ACTIVE_JOB.set(false);
                ui(() -> {
                    busy = false;
                    if (cancelled) status.setText(cancelReason + ".");
                    if ("ML Kit: running".contentEquals(mlResult.getText())) mlResult.setText("ML Kit: no completed result");
                    if ("GLM-OCR: running".contentEquals(glmResult.getText())) glmResult.setText("GLM-OCR: no completed result");
                    getWindow().clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
                    refresh();
                });
            }
        });
    }
    private void guardResources(boolean initial) throws IOException {
        ActivityManager am = getSystemService(ActivityManager.class);
        ActivityManager.MemoryInfo info = new ActivityManager.MemoryInfo();
        am.getMemoryInfo(info);
        long minimum = (initial ? 4096L : 1024L) * MIB;
        if (info.lowMemory || info.availMem < minimum) throw new IOException("Stopped: insufficient available memory (GLM precaution)");
        PowerManager pm = getSystemService(PowerManager.class);
        if (pm.getCurrentThermalStatus() >= PowerManager.THERMAL_STATUS_MODERATE)
            throw new IOException("Stopped: device thermal throttling; allow it to cool");
        if (cancelled) throw new InterruptedIOException("Cancelled");
    }
    private boolean canUseDetail() {
        ActivityManager.MemoryInfo info = new ActivityManager.MemoryInfo();
        getSystemService(ActivityManager.class).getMemoryInfo(info);
        Runtime runtime = Runtime.getRuntime();
        long heapFree = runtime.maxMemory() - (runtime.totalMemory() - runtime.freeMemory());
        return !info.lowMemory && info.availMem >= 512 * MIB && heapFree >= 128 * MIB;
    }
    private void guardMl() throws IOException {
        if (cancelled) throw new InterruptedIOException("Cancelled");
        ActivityManager.MemoryInfo info = new ActivityManager.MemoryInfo();
        getSystemService(ActivityManager.class).getMemoryInfo(info);
        if (info.lowMemory || info.availMem < 256 * MIB)
            throw new IOException("Stopped: insufficient available memory");
        if (getSystemService(PowerManager.class).getCurrentThermalStatus() >= PowerManager.THERMAL_STATUS_MODERATE)
            throw new IOException("Stopped: device thermal throttling; allow it to cool");
    }
    private void runMl() throws Exception { runMl(false, false); }
    private void runMlComparison() throws Exception { runMl(true, true); }

    private void runMl(boolean detail, boolean compare) throws Exception {
        guardMl();
        long started = SystemClock.elapsedRealtime();
        Bitmap original = detail && detailBitmap != null ? detailBitmap : bitmap;
        RectF crop = selectedCrop;
        Bitmap source = original;
        if (crop != null) {
            int[] r = ImageLimits.crop(original.getWidth(), original.getHeight(), crop.left, crop.top, crop.right, crop.bottom);
            Runtime rt = Runtime.getRuntime();
            if (rt.maxMemory() - (rt.totalMemory() - rt.freeMemory()) < 4L * r[2] * r[3] + 32 * MIB)
                throw new IOException("Not enough memory to crop; try fast mode or reselect a smaller photo");
            source = Bitmap.createBitmap(original, r[0], r[1], r[2], r[3]);
        }
        int width = source.getWidth(), height = source.getHeight();
        String input = width + " × " + height + (crop == null ? ", whole photo" : ", crop");
        StringBuilder readings = new StringBuilder();
        try (MlEngine engine = new MlEngine()) {
            guardMl();
            long pass = SystemClock.elapsedRealtime();
            String raw = engine.read(source);
            guardMl();
            long ms = SystemClock.elapsedRealtime() - pass;
            long totalMs = SystemClock.elapsedRealtime() - started;
            if (!compare) {
                ui(() -> {
                    if (cancelled) return;
                    mlResult.setText("ML Kit — " + totalMs
                        + " ms total (" + ms + " ms OCR, " + input + ")\n\n" + raw);
                    setReading(raw);
                    status.setText("ML Kit completed. Review the text above.");
                });
                return;
            }
            readings.append("ORIGINAL — ").append(ms).append(" ms OCR\n").append(raw);
            publishComparison(readings.toString(), input, started, false);
            for (boolean sharpen : new boolean[]{false, true}) {
                guardMl();
                Runtime rt = Runtime.getRuntime();
                long heapFree = rt.maxMemory() - (rt.totalMemory() - rt.freeMemory());
                if (heapFree < 4L * width * height + 32 * MIB)
                    throw new IOException("Insufficient memory for enhancement; original reading retained");
                String name = sharpen ? "SHARPENED" : "CONTRAST";
                ui(() -> status.setText("Reading " + name.toLowerCase(java.util.Locale.ROOT) + " variant…"));
                long prep = SystemClock.elapsedRealtime();
                Bitmap enhanced = MlImageEnhancement.transform(source, sharpen, () -> cancelled);
                long prepMs = SystemClock.elapsedRealtime() - prep;
                guardMl();
                pass = SystemClock.elapsedRealtime();
                String second = engine.read(enhanced);
                enhanced.recycle(); // SDK task has completed successfully.
                guardMl();
                readings.append("\n\n").append(name).append(" — ").append(prepMs).append(" ms prep, ")
                    .append(SystemClock.elapsedRealtime() - pass).append(" ms OCR\n").append(second);
                publishComparison(readings.toString(), input, started, sharpen);
            }
        }
        // Do not recycle input bitmaps here: an SDK timeout may leave native processing active.
        // Unreferenced bitmaps are reclaimed normally once the task releases them.
    }

    private void publishComparison(String raw, String input, long started, boolean complete) {
        long elapsed = SystemClock.elapsedRealtime() - started;
        ui(() -> {
            if (cancelled) return;
            mlResult.setText("ML Kit comparison — " + elapsed + " ms (" + input + ")"
                + (complete ? "" : " — PARTIAL, more passes pending or stopped")
                + "\n\n" + raw + "\n\nVerify every reading against the label. No match is not proof of absence.");
            if (complete) status.setText("ML Kit comparison completed; verify all readings.");
        });
    }
    /** Read no more than the existing output budget even if the worker writes concurrently. */
    private static String readOutput(File file) throws IOException {
        if (!file.isFile()) return "";
        ByteArrayOutputStream data = new ByteArrayOutputStream();
        try (InputStream input = new FileInputStream(file)) {
            byte[] buffer = new byte[8192];
            int n;
            while ((n = input.read(buffer)) != -1) {
                if (data.size() + n > OUTPUT_MAX) throw new IOException("Native output exceeded safety limit");
                data.write(buffer, 0, n);
            }
        }
        return new String(data.toByteArray(), StandardCharsets.UTF_8);
    }

    private final class GlmRun {
        final GlmProfile profile;
        final long started = SystemClock.elapsedRealtime();
        final GlmProfile.NativeProgress nativeProgress = new GlmProfile.NativeProgress();
        String phase = "Verifying model hashes", input = "not prepared";
        long lastUpdate = -1000, preflightMs = -1, hashMs = -1, nativeStarted = -1, nativeMs = -1;
        long minMemory = Long.MAX_VALUE;
        int maxThermal = -1;
        GlmRun(GlmProfile profile) { this.profile = profile; }
        void sample() {
            ActivityManager.MemoryInfo info = new ActivityManager.MemoryInfo();
            getSystemService(ActivityManager.class).getMemoryInfo(info);
            minMemory = Math.min(minMemory, info.availMem / MIB);
            maxThermal = Math.max(maxThermal, getSystemService(PowerManager.class).getCurrentThermalStatus());
        }
        void tick(String raw) {
            long now = SystemClock.elapsedRealtime();
            if (now - lastUpdate < 1000) return;
            lastUpdate = now;
            sample();
            String report = report("RUNNING");
            String state = phase + " — " + (now - started) / 1000 + "s elapsed";
            ui(() -> {
                if (cancelled) return;
                status.setText(state);
                glmDiagnostics.setText(report);
                if (!raw.isEmpty()) glmResult.setText("GLM-OCR — LIVE PARTIAL; NOT a complete transcription\n\n" + raw);
            });
        }
        String report(String outcome) {
            return "GLM performance lab — Q8, cold process\n"
                + "ABI=" + android.os.Build.SUPPORTED_ABIS[0] + "; Android API=" + android.os.Build.VERSION.SDK_INT
                + "; logical CPUs=" + Runtime.getRuntime().availableProcessors() + "\n"
                + profile.description() + "\ninput=" + input + "\nresult=" + outcome
                + "\ntotal ms=" + (SystemClock.elapsedRealtime() - started)
                + "\npreflight / image prep ms=" + preflightMs + "\nhash verification ms=" + hashMs
                + "\nnative process ms=" + (nativeStarted < 0 ? -1 : nativeMs >= 0 ? nativeMs : SystemClock.elapsedRealtime() - nativeStarted)
                + "\nminimum available system memory MiB=" + (minMemory == Long.MAX_VALUE ? -1 : minMemory)
                + "\nmaximum Android thermal status=" + maxThermal + "\n" + nativeProgress.report();
        }
    }

    private void runGlm(GlmProfile profile) {
        GlmRun run = new GlmRun(profile);
        File out = new File(session, "glm.stdout"), err = new File(session, "glm.stderr");
        File cropped = new File(session, "glm-crop.png");
        String raw = "", outcome = "Native worker did not complete";
        boolean complete = false;
        Process process = null;
        try {
            guardResources(true);
            run.tick("");
            long hashStart = SystemClock.elapsedRealtime();
            if (!MODEL_HASH.equals(ModelFiles.hash(model, () -> { run.tick(""); return cancelled; }, MODEL_MAX)) ||
                !VISION_HASH.equals(ModelFiles.hash(projector, () -> { run.tick(""); return cancelled; }, VISION_MAX)))
                throw new IOException("Model integrity failed; delete and reimport");
            run.hashMs = SystemClock.elapsedRealtime() - hashStart;
            guardResources(true);
            long prepStart = SystemClock.elapsedRealtime();
            run.phase = "Preparing input image";
            run.tick("");
            File inputFile = image;
            run.input = bitmap.getWidth() + " x " + bitmap.getHeight() + ", whole photo";
            RectF crop = selectedCrop;
            if (crop != null) {
                Bitmap original = detailBitmap != null ? detailBitmap : bitmap;
                int[] r = ImageLimits.crop(original.getWidth(), original.getHeight(), crop.left, crop.top, crop.right, crop.bottom);
                Runtime rt = Runtime.getRuntime();
                if (rt.maxMemory() - (rt.totalMemory() - rt.freeMemory()) < 4L * r[2] * r[3] + 48 * MIB)
                    throw new IOException("Insufficient heap for crop; select a smaller photo");
                Bitmap region = Bitmap.createBitmap(original, r[0], r[1], r[2], r[3]);
                Bitmap resized = region;
                try {
                    int[] target = ImageLimits.size(region.getWidth(), region.getHeight(), 2048, 2048L * 2048);
                    resized = Bitmap.createScaledBitmap(region, target[0], target[1], true);
                    ModelFiles.requireSpace(session, 32 * MIB);
                    try (OutputStream stream = new FileOutputStream(cropped)) {
                        if (!resized.compress(Bitmap.CompressFormat.PNG, 100, stream))
                            throw new IOException("Crop encoding failed");
                    }
                    run.input = target[0] + " x " + target[1] + ", selected crop";
                    inputFile = cropped;
                } finally {
                    if (resized != region) resized.recycle();
                    if (region != original) region.recycle();
                }
            }
            run.preflightMs = SystemClock.elapsedRealtime() - prepStart;
            guardResources(true);
            ModelFiles.requireSpace(session, 4 * MIB);
            File exe = new File(getApplicationInfo().nativeLibraryDir, "libocrcli.so");
            if (!exe.canExecute()) throw new IOException("Native benchmark executable unavailable");
            List<String> command = new ArrayList<>(java.util.Arrays.asList(exe.getAbsolutePath(),
                "-m", model.getAbsolutePath(), "--mmproj", projector.getAbsolutePath(),
                "--image", inputFile.getAbsolutePath(), "-p", "Text Recognition:"));
            command.addAll(profile.options());
            ProcessBuilder pb = new ProcessBuilder(command);
            pb.environment().put("OCR_LAB_PARENT_PID", Integer.toString(android.os.Process.myPid()));
            pb.redirectOutput(out); pb.redirectError(err);
            run.phase = "Starting native worker";
            run.nativeStarted = SystemClock.elapsedRealtime();
            process = pb.start();
            child = process;
            process.getOutputStream().close();
            while (!process.waitFor(250, TimeUnit.MILLISECONDS)) {
                guardResources(false);
                if (out.length() > OUTPUT_MAX || err.length() > OUTPUT_MAX)
                    throw new IOException("Native output exceeded safety limit");
                if (profile.timedOut(SystemClock.elapsedRealtime() - run.nativeStarted))
                    throw new IOException("Native inference timeout (" + profile.timeoutSeconds + "s)");
                if (SystemClock.elapsedRealtime() - run.lastUpdate >= 1000) {
                    run.nativeProgress.parse(readOutput(err));
                    run.phase = run.nativeProgress.stage;
                    run.tick(readOutput(out));
                }
            }
            if (cancelled) throw new InterruptedIOException("Cancelled");
            guardResources(false);
            if (profile.timedOut(SystemClock.elapsedRealtime() - run.nativeStarted))
                throw new IOException("Native inference timeout (" + profile.timeoutSeconds + "s)");
            run.nativeProgress.parse(readOutput(err));
            raw = readOutput(out);
            int code = process.exitValue();
            complete = code == 0 && !raw.trim().isEmpty() && run.nativeProgress.doneMs >= 0;
            outcome = complete ? "Completed" : code != 0
                ? "Native exit " + code + " (" + run.nativeProgress.stage + ")"
                : "Empty or incomplete native result";
        } catch (IOException e) {
            outcome = cancelled ? cancelReason : e.getMessage();
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
            outcome = "Interrupted";
        } catch (OutOfMemoryError e) {
            outcome = "Stopped: insufficient app memory";
        } catch (Exception e) {
            outcome = "Failed: " + e.getClass().getSimpleName();
        } finally {
            if (process != null && process.isAlive()) {
                process.destroyForcibly();
                try { process.waitFor(5, TimeUnit.SECONDS); }
                catch (InterruptedException e) { Thread.currentThread().interrupt(); }
            }
            if (run.nativeStarted >= 0) run.nativeMs = SystemClock.elapsedRealtime() - run.nativeStarted;
            if (!complete) {
                try { run.nativeProgress.parse(readOutput(err)); } catch (IOException ignored) {}
                try { raw = readOutput(out); } catch (IOException ignored) {}
            }
            child = null;
            out.delete(); err.delete(); cropped.delete();
            run.sample();
            final boolean ok = complete && !cancelled;
            final String result = cancelled ? cancelReason : outcome;
            final String reading = raw;
            final String report = run.report(result);
            ui(() -> {
                if (ok && !cancelled) setReading(reading);
                lastDiagnostics = report;
                glmDiagnostics.setText(report);
                glmResult.setText("GLM-OCR Q8 — " + (ok ? "COMPLETE (verify label)" : "INCOMPLETE / FAILED: " + result)
                    + "\n\n" + reading);
                status.setText(ok ? "GLM-OCR completed; verify transcription." : "GLM-OCR: " + result);
            });
        }
    }
    @Override protected void onStop() {
        requestCancel("Backgrounded; task cancelled");
        super.onStop();
    }
    @Override protected void onDestroy() {
        destroyed = true;
        if (!cancelled) cancelReason = "Activity destroyed; task cancelled";
        cancelled = true;
        Process p = child; if (p != null) p.destroyForcibly();
        worker.shutdown();
        if (!busy) clearSession(session);
        super.onDestroy();
    }
}
