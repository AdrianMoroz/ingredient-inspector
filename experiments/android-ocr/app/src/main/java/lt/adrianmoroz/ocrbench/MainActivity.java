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
    private Spinner glmThreads, glmVisionThreads, glmBatchThreads, glmTimeout, glmBatch, glmFlash, glmBackend;
    private Button exportDiagnostics;
    private String lastDiagnostics = "";
    private CropPreview preview;
    private Button resetCrop, review;
    private FieldNotes notes;
    private String completed = "";

    private Runnable unregisterBack;

    // Leave the system in charge at the root, including the back-to-home animation.
    void setInAppBack(boolean enabled) {
        if (android.os.Build.VERSION.SDK_INT < 33) return;
        if (enabled && unregisterBack == null) {
            unregisterBack = BackApi33.register(this);
        } else if (!enabled && unregisterBack != null) {
            unregisterBack.run();
            unregisterBack = null;
        }
    }

    @android.annotation.TargetApi(33)
    private static final class BackApi33 {
        static Runnable register(MainActivity host) {
            android.window.OnBackInvokedDispatcher dispatcher = host.getOnBackInvokedDispatcher();
            android.window.OnBackInvokedCallback callback = host::handleBack;
            dispatcher.registerOnBackInvokedCallback(
                android.window.OnBackInvokedDispatcher.PRIORITY_DEFAULT, callback);
            return () -> dispatcher.unregisterOnBackInvokedCallback(callback);
        }
    }

    private boolean handleBack() {
        if (busy) {
            requestCancel();
            return true;
        }
        return notes != null && notes.back();
    }

    // Android 10–12 and devices using legacy dispatch.
    @Override public void onBackPressed() {
        if (!handleBack()) super.onBackPressed();
    }

    private void setReading(String value) {
        completed = value;
        review.setVisibility(value.trim().isEmpty() ? android.view.View.GONE : android.view.View.VISIBLE);
    }

    private TextView cropStatus;
    private Button cancel, ml, mlDetail, mlCompare, glm;
    private Bitmap bitmap;
    boolean hasPhoto() { return bitmap != null; }
    private Bitmap detailBitmap;
    private RectF selectedCrop;
    private static final int ML_MAX_EDGE = 4096;
    private static final long ML_MAX_PIXELS = 8_000_000L;
    private File image, model, projector, session;
    private volatile Process child;
    private volatile boolean cancelled, destroyed;
    private volatile String cancelReason;
    private boolean busy = false;
    private static boolean startupCleaned;
    private static final java.util.concurrent.atomic.AtomicBoolean ACTIVE_JOB = new java.util.concurrent.atomic.AtomicBoolean();

    @Override protected void attachBaseContext(android.content.Context base) {
        super.attachBaseContext(AppLanguage.apply(base));
    }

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
                Toast.makeText(this, getString(R.string.ml_stopping), Toast.LENGTH_SHORT).show();
                return;
            }
            startActivity(new Intent(this, BarcodeActivity.class));
        });
        button(layout, getString(R.string.home), () -> notes.home());
        TextView title = label(layout, getString(R.string.frame_the_list));
        title.setTextSize(34);
        title.setTypeface(android.graphics.Typeface.DEFAULT_BOLD);
        title.setAccessibilityHeading(true);
        label(layout, getString(R.string.research_notice) +
            (MlEngine.available() ? getString(R.string.ml_notice) : getString(R.string.offline_notice)));
        status = label(layout, getString(R.string.select_an_ingredient_photograph));
        status.setAccessibilityLiveRegion(android.view.View.ACCESSIBILITY_LIVE_REGION_POLITE);
        InspectorStyle.style(button(layout, getString(R.string.select_photo), () -> pick(PHOTO, "image/*")), InspectorStyle.INK);
        review = button(layout, getString(R.string.review_action), () -> notes.editor(completed, notes::openLab));
        InspectorStyle.style(review, InspectorStyle.TINT);
        setReading("");
        button(layout, getString(R.string.clear_photo_and_results), () -> clearPhoto());
        cropStatus = label(layout, getString(R.string.crop_instructions));
        preview = new CropPreview(this, this::cropChanged);
        layout.addView(preview, new LinearLayout.LayoutParams(
            LinearLayout.LayoutParams.MATCH_PARENT, (int) (300 * getResources().getDisplayMetrics().density)));
        resetCrop = button(layout, getString(R.string.use_whole_photo), () -> preview.resetCrop());
        label(layout, getString(R.string.ingredient_ocr_lab)).setTextSize(23);
        models = label(layout, "");
        button(layout, getString(R.string.import_glm_ocr_q8_model), () -> pick(MODEL, "*/*"));
        button(layout, getString(R.string.import_glm_ocr_q8_vision_file), () -> pick(VISION, "*/*"));
        button(layout, getString(R.string.delete_local_models), () -> {
            boolean ok = (!model.exists() || model.delete()) & (!projector.exists() || projector.delete());
            status.setText(ok ? getString(R.string.models_removed) : getString(R.string.could_not_remove_all_models));
            refresh();
        });
        if (MlEngine.available()) {
            ml = button(layout, getString(R.string.run_google_ml_kit_fast), () -> {
                setReading("");
                mlResult.setText(getString(R.string.ml_kit_running));
                start(getString(R.string.running_ml_kit), this::runMl);
            });
            mlDetail = button(layout, getString(R.string.run_ml_kit_high_detail), () -> {
                setReading("");
                mlResult.setText(getString(R.string.ml_kit_running));
                start(getString(R.string.reading_high_detail_image), () -> runMl(true, false));
            });
            mlCompare = button(layout, getString(R.string.compare_ml), () -> {
                setReading("");
                mlResult.setText(getString(R.string.ml_kit_running));
                start(getString(R.string.comparing_ml), this::runMlComparison);
            });
        }
        boolean hasVulkan = new File(getApplicationInfo().nativeLibraryDir, "libocrcli_vulkan.so").canExecute();
        label(layout, getString(hasVulkan ? R.string.glm_vulkan_lab : R.string.glm_lab));
        glmBackend = setting(layout, getString(R.string.glm_backend),
            hasVulkan ? GlmProfile.BACKENDS : new String[]{GlmProfile.CPU}, 0);
        glmThreads = setting(layout, getString(R.string.generation_threads), GlmProfile.THREADS, 1);
        glmVisionThreads = setting(layout, getString(R.string.vision_threads), GlmProfile.THREADS, 1);
        glmBatchThreads = setting(layout, getString(R.string.prompt_batch_threads), GlmProfile.THREADS, 1);
        glmTimeout = setting(layout, getString(R.string.native_timeout), GlmProfile.TIMEOUTS, 0);
        glmBatch = setting(layout, getString(R.string.batch_microbatch_tokens), GlmProfile.BATCHES, 0);
        glmFlash = setting(layout, getString(R.string.flash_attention_experimental), GlmProfile.FLASH, 0);
        label(layout, getString(R.string.lab_warning));
        glm = button(layout, getString(R.string.run_glm), () -> {
            GlmProfile profile = new GlmProfile(choice(glmThreads), choice(glmVisionThreads), choice(glmBatchThreads),
                choice(glmTimeout), choice(glmBatch), choice(glmFlash), choice(glmBackend));
            setReading("");
            glmResult.setText(getString(R.string.glm_ocr_running));
            lastDiagnostics = "";
            glmDiagnostics.setText(getString(R.string.starting_benchmark));
            start(getString(R.string.checking_model), () -> runGlm(profile));
        });
        exportDiagnostics = button(layout, getString(R.string.save_diagnostics), () -> {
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
        cancel.setText(getString(R.string.cancel_current_task));
        cancel.setEnabled(false);
        cancel.setOnClickListener(v -> requestCancel());
        layout.addView(cancel);
        mlResult = label(layout, MlEngine.available() ? getString(R.string.ml_kit_not_run) : "");
        mlResult.setTextIsSelectable(true);
        glmResult = label(layout, getString(R.string.glm_ocr_not_run));
        glmResult.setTextIsSelectable(true);
        glmDiagnostics = label(layout, getString(R.string.no_glm_diagnostics_yet));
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
        cropStatus.setText(getString(R.string.crop_instructions));
        image.delete();
        mlResult.setText(MlEngine.available() ? getString(R.string.ml_kit_not_run) : "");
        glmResult.setText(getString(R.string.glm_ocr_not_run));
        lastDiagnostics = "";
        glmDiagnostics.setText(getString(R.string.no_glm_diagnostics_yet));
        status.setText(getString(R.string.photo_cleared));
        refresh();
    }
    private void cropChanged() {
        setReading("");
        selectedCrop = preview.crop();
        cropStatus.setText(selectedCrop == null ? getString(R.string.whole_photo_selected) :
            getString(R.string.crop_selected));
        mlResult.setText(MlEngine.available() ? getString(R.string.ml_kit_not_run) : "");
        glmResult.setText(getString(R.string.glm_ocr_not_run));
        lastDiagnostics = "";
        glmDiagnostics.setText(getString(R.string.no_glm_diagnostics_yet));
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
        models.setText(getString(R.string.model_file) + (model.isFile() ? getString(R.string.imported) : getString(R.string.missing)) +
            getString(R.string.vision_file) + (projector.isFile() ? getString(R.string.imported) : getString(R.string.missing)));
        for (Button b : actions) b.setEnabled(!busy);
        if (ml != null) ml.setEnabled(!busy && bitmap != null);
        if (mlDetail != null) mlDetail.setEnabled(!busy && bitmap != null);
        preview.setEnabled(!busy && bitmap != null);
        for (Spinner setting : new Spinner[]{glmThreads, glmVisionThreads, glmBatchThreads, glmTimeout, glmBatch, glmFlash, glmBackend})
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
        if (!"content".equals(uri.getScheme())) { status.setText(getString(R.string.unsupported_file_source)); return; }
        if (request == EXPORT) {
            String report = lastDiagnostics;
            if (report.isEmpty()) return;
            start(getString(R.string.saving_diagnostics), () -> {
                try (OutputStream out = getContentResolver().openOutputStream(uri, "wt")) {
                    if (out == null) throw new IOException("Cannot open diagnostics destination");
                    out.write(report.getBytes(StandardCharsets.UTF_8));
                }
                ui(() -> status.setText(getString(R.string.diagnostics_saved)));
            });
        } else if (request == PHOTO) {
            clearPhoto();
            start(getString(R.string.preparing_photo), () -> {
                boolean detail = canUseDetail();
                Bitmap original = ImageDecoder.decodeBitmap(ImageDecoder.createSource(getContentResolver(), uri),
                    (decoder, info, source) -> {
                        int w = info.getSize().getWidth(), h = info.getSize().getHeight();
                        if (w <= 0 || h <= 0 || w > 16000 || h > 16000 || (long)w * h > 100_000_000L)
                            throw new IllegalArgumentException(getString(R.string.image_too_large));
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
                        if (!next.compress(Bitmap.CompressFormat.PNG, 100, out)) throw new IOException(getString(R.string.image_encode_failed));
                    }
                    if (cancelled) throw new InterruptedIOException(getString(R.string.cancelled));
                    Files.move(tmp.toPath(), image.toPath(), StandardCopyOption.ATOMIC_MOVE, StandardCopyOption.REPLACE_EXISTING);
                    ui(() -> {
                        if (cancelled) { image.delete(); return; }
                        bitmap = next;
                        detailBitmap = original;
                        preview.setPhoto(next);
                        status.setText(getString(R.string.image_ready) + next.getWidth() + " × " + next.getHeight()
                            + (MlEngine.available() ? getString(R.string.high_detail) + original.getWidth() + " × " + original.getHeight()
                                + (detail ? ")" : getString(R.string.low_memory_resolution)) : ""));
                    });
                } finally { tmp.delete(); }
            });
        } else if (request == MODEL || request == VISION) {
            start(getString(R.string.copying_model), () -> {
                try (InputStream in = getContentResolver().openInputStream(uri)) {
                    if (in == null) throw new IOException(getString(R.string.cannot_open_selected_file));
                    ModelFiles.copyVerified(in, request == MODEL ? model : projector,
                        request == MODEL ? MODEL_HASH : VISION_HASH,
                        request == MODEL ? MODEL_MAX : VISION_MAX, () -> cancelled);
                }
                ui(() -> status.setText(getString(R.string.model_verified_and_imported)));
            });
        }
    }
    @FunctionalInterface interface Job { void run() throws Exception; }
    private void ui(Runnable r) { runOnUiThread(() -> { if (!destroyed) r.run(); }); }
    private void requestCancel() { requestCancel(getString(R.string.cancelled)); }
    private void requestCancel(String reason) {
        if (!busy || cancelled) return;
        cancelReason = reason;
        cancelled = true;
        Process p = child;
        if (p != null) p.destroyForcibly();
        status.setText(getString(R.string.cancelling));
        refresh();
    }
    private void start(String message, Job job) {
        if (busy) return;
        if (MlEngine.isProcessing() || !ACTIVE_JOB.compareAndSet(false, true)) {
            status.setText(getString(R.string.task_stopping));
            if (getString(R.string.ml_kit_running).contentEquals(mlResult.getText())) mlResult.setText(getString(R.string.ml_kit_no_completed_result));
            if (getString(R.string.glm_ocr_running).contentEquals(glmResult.getText())) glmResult.setText(getString(R.string.glm_ocr_no_completed_result));
            return;
        }
        busy = true; cancelReason = getString(R.string.cancelled); cancelled = false; status.setText(message); refresh();
        getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
        worker.submit(() -> {
            try { job.run(); }
            catch (Exception e) {
                ui(() -> status.setText(cancelled ? getString(R.string.cancelled_status) : getString(R.string.failed) + e.getMessage()));
            } catch (OutOfMemoryError e) {
                ui(() -> status.setText(getString(R.string.low_memory)));
            } finally {
                if (destroyed) clearSession(session);
                ACTIVE_JOB.set(false);
                ui(() -> {
                    busy = false;
                    if (cancelled) status.setText(cancelReason + ".");
                    if (getString(R.string.ml_kit_running).contentEquals(mlResult.getText())) mlResult.setText(getString(R.string.ml_kit_no_completed_result));
                    if (getString(R.string.glm_ocr_running).contentEquals(glmResult.getText())) glmResult.setText(getString(R.string.glm_ocr_no_completed_result));
                    getWindow().clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
                    refresh();
                });
            }
        });
    }
    private boolean canUseDetail() {
        ActivityManager.MemoryInfo info = new ActivityManager.MemoryInfo();
        getSystemService(ActivityManager.class).getMemoryInfo(info);
        Runtime runtime = Runtime.getRuntime();
        long heapFree = runtime.maxMemory() - (runtime.totalMemory() - runtime.freeMemory());
        return !info.lowMemory && info.availMem >= 512 * MIB && heapFree >= 128 * MIB;
    }
    private void guardMl() throws IOException {
        if (cancelled) throw new InterruptedIOException(getString(R.string.cancelled));
        ActivityManager.MemoryInfo info = new ActivityManager.MemoryInfo();
        getSystemService(ActivityManager.class).getMemoryInfo(info);
        if (info.lowMemory || info.availMem < 256 * MIB)
            throw new IOException(getString(R.string.memory_stop));
        if (getSystemService(PowerManager.class).getCurrentThermalStatus() >= PowerManager.THERMAL_STATUS_MODERATE)
            throw new IOException(getString(R.string.thermal_stop));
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
                throw new IOException(getString(R.string.crop_low_memory));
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
                    status.setText(getString(R.string.ml_complete));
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
                    throw new IOException(getString(R.string.enhancement_low_memory));
                String name = sharpen ? "SHARPENED" : "CONTRAST";
                ui(() -> status.setText(getString(sharpen ? R.string.read_sharpened : R.string.read_contrast)));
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
                + (complete ? "" : getString(R.string.partial_result))
                + "\n\n" + raw + getString(R.string.compare_warning));
            if (complete) status.setText(getString(R.string.compare_complete));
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
        GlmProfile.ResourceSnapshot firstSnapshot;
        String stopSnapshot = "not triggered";
        GlmRun(GlmProfile profile) { this.profile = profile; }
        GlmProfile.ResourceSnapshot sample() {
            ActivityManager.MemoryInfo info = new ActivityManager.MemoryInfo();
            getSystemService(ActivityManager.class).getMemoryInfo(info);
            int thermal = getSystemService(PowerManager.class).getCurrentThermalStatus();
            GlmProfile.ResourceSnapshot snapshot = new GlmProfile.ResourceSnapshot(
                info.availMem, info.totalMem, info.threshold, info.lowMemory, thermal);
            if (firstSnapshot == null) firstSnapshot = snapshot;
            minMemory = Math.min(minMemory, info.availMem / MIB);
            maxThermal = Math.max(maxThermal, thermal);
            return snapshot;
        }
        void guard(boolean initial) throws IOException {
            GlmProfile.ResourceSnapshot snapshot = sample();
            if (snapshot.stopsForMemory(initial)) {
                stopSnapshot = "memory; " + snapshot.report(initial) + "; phase=" + phase;
                throw new IOException(getString(R.string.glm_low_memory));
            }
            if (snapshot.thermal >= PowerManager.THERMAL_STATUS_MODERATE) {
                stopSnapshot = "thermal; " + snapshot.report(initial) + "; phase=" + phase;
                throw new IOException(getString(R.string.thermal_stop));
            }
            if (cancelled) throw new InterruptedIOException(getString(R.string.cancelled));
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
                if (!raw.isEmpty()) glmResult.setText(getString(R.string.live_partial) + raw);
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
                + "\nmaximum Android thermal status=" + maxThermal
                + "\ninitial resource snapshot=" + (firstSnapshot == null ? "not sampled" : firstSnapshot.report(true))
                + "\nresource stop snapshot=" + stopSnapshot + "\n" + nativeProgress.report();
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
            run.guard(true);
            run.tick("");
            long hashStart = SystemClock.elapsedRealtime();
            if (!MODEL_HASH.equals(ModelFiles.hash(model, () -> { run.tick(""); return cancelled; }, MODEL_MAX)) ||
                !VISION_HASH.equals(ModelFiles.hash(projector, () -> { run.tick(""); return cancelled; }, VISION_MAX)))
                throw new IOException(getString(R.string.model_integrity_failed));
            run.hashMs = SystemClock.elapsedRealtime() - hashStart;
            run.guard(true);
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
                    throw new IOException(getString(R.string.crop_heap_error));
                Bitmap region = Bitmap.createBitmap(original, r[0], r[1], r[2], r[3]);
                Bitmap resized = region;
                try {
                    int[] target = ImageLimits.size(region.getWidth(), region.getHeight(), 2048, 2048L * 2048);
                    resized = Bitmap.createScaledBitmap(region, target[0], target[1], true);
                    ModelFiles.requireSpace(session, 32 * MIB);
                    try (OutputStream stream = new FileOutputStream(cropped)) {
                        if (!resized.compress(Bitmap.CompressFormat.PNG, 100, stream))
                            throw new IOException(getString(R.string.crop_encoding_failed));
                    }
                    run.input = target[0] + " x " + target[1] + ", selected crop";
                    inputFile = cropped;
                } finally {
                    if (resized != region) resized.recycle();
                    if (region != original) region.recycle();
                }
            }
            run.preflightMs = SystemClock.elapsedRealtime() - prepStart;
            run.guard(true);
            ModelFiles.requireSpace(session, 4 * MIB);
            File exe = new File(getApplicationInfo().nativeLibraryDir, profile.workerName());
            if (!exe.canExecute()) throw new IOException("Native benchmark executable unavailable");
            List<String> command = new ArrayList<>(java.util.Arrays.asList(exe.getAbsolutePath(),
                "-m", model.getAbsolutePath(), "--mmproj", projector.getAbsolutePath(),
                "--image", inputFile.getAbsolutePath(), "-p", "Text Recognition:"));
            command.addAll(profile.options());
            ProcessBuilder pb = new ProcessBuilder(command);
            pb.environment().put("OCR_LAB_PARENT_PID", Integer.toString(android.os.Process.myPid()));
            pb.environment().put("OCR_LAB_VISION_THREADS", Integer.toString(profile.visionThreads));
            pb.environment().put("OCR_LAB_VULKAN_VISION", profile.vulkan() ? "1" : "0");
            pb.redirectOutput(out); pb.redirectError(err);
            run.phase = "Starting native worker";
            run.nativeStarted = SystemClock.elapsedRealtime();
            process = pb.start();
            child = process;
            process.getOutputStream().close();
            while (!process.waitFor(250, TimeUnit.MILLISECONDS)) {
                run.guard(false);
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
            if (cancelled) throw new InterruptedIOException(getString(R.string.cancelled));
            run.guard(false);
            if (profile.timedOut(SystemClock.elapsedRealtime() - run.nativeStarted))
                throw new IOException("Native inference timeout (" + profile.timeoutSeconds + "s)");
            run.nativeProgress.parse(readOutput(err));
            raw = readOutput(out);
            int code = process.exitValue();
            complete = code == 0 && !raw.trim().isEmpty() && run.nativeProgress.doneMs >= 0
                && run.nativeProgress.effectiveVisionThreads == profile.visionThreads
                && run.nativeProgress.confirmsBackend(profile);
            outcome = complete ? "Completed" : run.nativeProgress.vulkanUnavailable
                ? "Vulkan device unavailable; select CPU to retry" : code != 0
                ? "Native exit " + code + " (" + run.nativeProgress.stage + ")"
                : run.nativeProgress.effectiveVisionThreads != profile.visionThreads
                    ? "Native vision thread setting not confirmed"
                    : !run.nativeProgress.confirmsBackend(profile) ? "Native vision backend not confirmed"
                    : "Empty or incomplete native result";
        } catch (IOException e) {
            outcome = cancelled ? cancelReason : e.getMessage();
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
            outcome = "Interrupted";
        } catch (OutOfMemoryError e) {
            outcome = getString(R.string.stopped_insufficient_app_memory);
        } catch (Exception e) {
            outcome = getString(R.string.failed) + e.getClass().getSimpleName();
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
                glmResult.setText("GLM-OCR Q8 — " + (ok ? getString(R.string.complete_verify_label) : getString(R.string.incomplete_failed) + result)
                    + "\n\n" + reading);
                status.setText(ok ? getString(R.string.glm_complete) : "GLM-OCR: " + result);
            });
        }
    }
    @Override protected void onStop() {
        requestCancel(getString(R.string.backgrounded_task_cancelled));
        super.onStop();
    }
    @Override protected void onDestroy() {
        setInAppBack(false);
        destroyed = true;
        if (!cancelled) cancelReason = "Activity destroyed; task cancelled";
        cancelled = true;
        Process p = child; if (p != null) p.destroyForcibly();
        worker.shutdown();
        if (!busy) clearSession(session);
        super.onDestroy();
    }
}
