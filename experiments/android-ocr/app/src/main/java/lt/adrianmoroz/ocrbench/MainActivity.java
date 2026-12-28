package lt.adrianmoroz.ocrbench;

import android.app.Activity;
import android.app.ActivityManager;
import android.content.Intent;
import android.graphics.Bitmap;
import android.graphics.ImageDecoder;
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
    private static final int PHOTO = 1, MODEL = 2, VISION = 3;
    private static final long MIB = ModelFiles.MIB;
    private final ExecutorService worker = Executors.newSingleThreadExecutor();
    private final List<Button> actions = new ArrayList<>();
    private TextView status, models, mlResult, glmResult;
    private ImageView preview;
    private Button cancel, ml, mlCompare, glm;
    private Bitmap bitmap;
    private Uri selectedPhoto;
    private static final int ML_MAX_EDGE = 4096;
    private File image, model, projector, session;
    private volatile Process child;
    private volatile boolean cancelled, destroyed;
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
        layout.setPadding(24, 24, 24, 24);
        scroll.addView(layout);
        scroll.setOnApplyWindowInsetsListener((v, insets) -> {
            scroll.setPadding(insets.getSystemWindowInsetLeft(), insets.getSystemWindowInsetTop(),
                insets.getSystemWindowInsetRight(), insets.getSystemWindowInsetBottom());
            return insets;
        });
        setContentView(scroll);
        TextView title = label(layout, "Ingredient OCR Lab");
        title.setTextSize(25);
        label(layout, "Research only. No allergy safety verdict. " +
            (MlEngine.available() ? "Google ML Kit may collect metrics; test in airplane mode." : "Offline edition; no Google ML Kit."));
        status = label(layout, "Select a cropped ingredient photograph.");
        button(layout, "Select photo", () -> pick(PHOTO, "image/*"));
        button(layout, "Clear photo and results", () -> clearPhoto());
        preview = new ImageView(this);
        preview.setAdjustViewBounds(true);
        preview.setMaxHeight(520);
        layout.addView(preview);
        models = label(layout, "");
        button(layout, "Import GLM-OCR Q8 model", () -> pick(MODEL, "*/*"));
        button(layout, "Import GLM-OCR Q8 vision file", () -> pick(VISION, "*/*"));
        button(layout, "Delete local models", () -> {
            boolean ok = (!model.exists() || model.delete()) & (!projector.exists() || projector.delete());
            status.setText(ok ? "Models removed." : "Could not remove all models.");
            refresh();
        });
        if (MlEngine.available()) {
            ml = button(layout, "Run Google ML Kit", () -> {
                mlResult.setText("ML Kit: running");
                start("Running ML Kit…", this::runMl);
            });
            mlCompare = button(layout, "Compare ML Kit (original + enhanced)", () -> {
                mlResult.setText("ML Kit: running");
                start("Comparing original and enhanced image…", this::runMlComparison);
            });
        }
        glm = button(layout, "Run GLM-OCR Q8 (CPU)", () -> {
            glmResult.setText("GLM-OCR: running");
            start("Checking model integrity and available resources…", this::runGlm);
        });
        cancel = new Button(this);
        cancel.setText("Cancel current task");
        cancel.setEnabled(false);
        cancel.setOnClickListener(v -> requestCancel());
        layout.addView(cancel);
        mlResult = label(layout, MlEngine.available() ? "ML Kit: not run" : "");
        mlResult.setTextIsSelectable(true);
        glmResult = label(layout, "GLM-OCR: not run");
        glmResult.setTextIsSelectable(true);
        refresh();
    }
    private static void clearSession(File dir) {
        // No recursive traversal or following arbitrary paths.
        if (dir == null || !dir.isDirectory()) return;
        for (String name : new String[]{"input.png", "input.partial", "glm.stdout", "glm.stderr"}) new File(dir, name).delete();
        dir.delete();
    }
    private void clearPhoto() {
        preview.setImageDrawable(null);
        bitmap = null;
        selectedPhoto = null;
        image.delete();
        mlResult.setText(MlEngine.available() ? "ML Kit: not run" : "");
        glmResult.setText("GLM-OCR: not run");
        status.setText("Photo cleared.");
        refresh();
    }
    private TextView label(LinearLayout l, String text) {
        TextView t = new TextView(this);
        t.setText(text); t.setTextSize(16); t.setPadding(0, 12, 0, 12); l.addView(t);
        return t;
    }
    private Button button(LinearLayout l, String text, Runnable task) {
        Button b = new Button(this); b.setText(text); b.setOnClickListener(v -> task.run());
        l.addView(b); actions.add(b); return b;
    }
    private void refresh() {
        models.setText("Model file: " + (model.isFile() ? "imported" : "missing") +
            "\nVision file: " + (projector.isFile() ? "imported" : "missing"));
        for (Button b : actions) b.setEnabled(!busy);
        if (ml != null) ml.setEnabled(!busy && bitmap != null);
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
        if (request == PHOTO) {
            clearPhoto();
            start("Preparing identical image for both engines…", () -> {
                Bitmap next = ImageDecoder.decodeBitmap(ImageDecoder.createSource(getContentResolver(), uri),
                    (decoder, info, source) -> {
                        int w = info.getSize().getWidth(), h = info.getSize().getHeight();
                        if (w <= 0 || h <= 0 || w > 16000 || h > 16000 || (long)w * h > 100_000_000L)
                            throw new IllegalArgumentException("Image dimensions exceed experiment limits");
                        double scale = Math.min(1.0, 2048.0 / Math.max(w, h));
                        decoder.setTargetSize(Math.max(1, (int)(w * scale)), Math.max(1, (int)(h * scale)));
                        decoder.setAllocator(ImageDecoder.ALLOCATOR_SOFTWARE);
                    });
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
                        selectedPhoto = uri;
                        preview.setImageBitmap(next);
                        status.setText("Image ready: " + next.getWidth() + " × " + next.getHeight());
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
    private void requestCancel() {
        if (!busy) return;
        cancelled = true;
        Process p = child;
        if (p != null) p.destroyForcibly();
        status.setText("Cancelling; waiting for operation to stop…");
        refresh();
    }
    private void start(String message, Job job) {
        if (busy) return;
        if (!ACTIVE_JOB.compareAndSet(false, true)) { status.setText("Previous operation is still stopping; try again shortly."); return; }
        busy = true; cancelled = false; status.setText(message); refresh();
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
                    if (cancelled) status.setText("Cancelled.");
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
    private void runMl() throws Exception {
        long start = SystemClock.elapsedRealtime();
        Bitmap source = mlImage();
        try {
            long decodeMs = SystemClock.elapsedRealtime() - start;
            if (cancelled) return;
            String text = MlEngine.read(source);
            long ms = SystemClock.elapsedRealtime() - start;
            if (!cancelled) ui(() -> {
                if (cancelled) return;
                mlResult.setText("ML Kit — " + ms + " ms (decode " + decodeMs + " ms, input "
                    + source.getWidth() + " × " + source.getHeight() + ")\\n\\n" + text);
                status.setText("ML Kit completed.");
            });
        } finally {
            if (source != bitmap) source.recycle();
        }
    }

    private Bitmap mlImage() throws IOException {
        // Decode the original through the user's local document provider. GLM's 2048px
        // image remains unchanged, so both engines can still be compared at 2048px.
        Uri uri = selectedPhoto;
        if (uri == null) return bitmap; // Instrumentation's synthetic fixture.
        try {
            return ImageDecoder.decodeBitmap(ImageDecoder.createSource(getContentResolver(), uri),
                (decoder, info, source) -> {
                    int w = info.getSize().getWidth(), h = info.getSize().getHeight();
                    if (w <= 0 || h <= 0 || w > 16000 || h > 16000 || (long) w * h > 100_000_000L)
                        throw new IllegalArgumentException("Image dimensions exceed experiment limits");
                    double scale = Math.min(1.0, (double) ML_MAX_EDGE / Math.max(w, h));
                    decoder.setTargetSize(Math.max(1, (int) (w * scale)), Math.max(1, (int) (h * scale)));
                    decoder.setAllocator(ImageDecoder.ALLOCATOR_SOFTWARE);
                });
        } catch (RuntimeException e) {
            throw new IOException("Unable to decode full-resolution ML Kit image", e);
        }
    }

    private void runMlComparison() throws Exception {
        long started = SystemClock.elapsedRealtime();
        Bitmap source = mlImage();
        try {
            if (cancelled) return;
            String baseline = MlEngine.read(source);
            long baselineMs = SystemClock.elapsedRealtime() - started;
            if (cancelled) return;
            Bitmap enhanced = MlImageEnhancement.contrast(source);
            String second;
            try {
                second = MlEngine.read(enhanced);
            } finally {
                enhanced.recycle();
            }
            long totalMs = SystemClock.elapsedRealtime() - started;
            if (!cancelled) ui(() -> {
                if (cancelled) return;
                mlResult.setText("ML Kit comparison — " + totalMs + " ms total (baseline "
                    + baselineMs + " ms, " + source.getWidth() + " × " + source.getHeight()
                    + ")\\n\\nORIGINAL (unaltered):\\n" + baseline
                    + "\\n\\nCONTRAST-ENHANCED (experimental, may be worse):\\n" + second
                    + "\\n\\nCompare against the photograph. Neither pass proves an ingredient is absent.");
                status.setText("ML Kit comparison completed; verify both readings.");
            });
        } finally {
            if (source != bitmap) source.recycle();
        }
    }
    private void runGlm() throws Exception {
        guardResources(true);
        if (!MODEL_HASH.equals(ModelFiles.hash(model, () -> cancelled, MODEL_MAX)) ||
            !VISION_HASH.equals(ModelFiles.hash(projector, () -> cancelled, VISION_MAX)))
            throw new IOException("Model integrity failed; delete and reimport");
        guardResources(true);
        ModelFiles.requireSpace(session, 4 * MIB);
        File exe = new File(getApplicationInfo().nativeLibraryDir, "libocrcli.so");
        if (!exe.canExecute()) throw new IOException("Native benchmark executable unavailable");
        File out = new File(session, "glm.stdout"), err = new File(session, "glm.stderr");
        long start = SystemClock.elapsedRealtime();
        try {
            ProcessBuilder pb = new ProcessBuilder(exe.getAbsolutePath(),
                "-m", model.getAbsolutePath(), "--mmproj", projector.getAbsolutePath(),
                "--image", image.getAbsolutePath(), "-p", "Text Recognition:",
                "-c", "4096", "-n", "1024", "-t", "4", "-ngl", "0", "--temp", "0", "--log-disable");
            pb.environment().put("OCR_LAB_PARENT_PID", Integer.toString(android.os.Process.myPid()));
            pb.redirectOutput(out); pb.redirectError(err);
            child = pb.start();
            child.getOutputStream().close();
            while (!child.waitFor(250, TimeUnit.MILLISECONDS)) {
                guardResources(false);
                if (out.length() > OUTPUT_MAX || err.length() > OUTPUT_MAX) throw new IOException("Native output exceeded safety limit");
                if (SystemClock.elapsedRealtime() - start > 180_000) throw new IOException("GLM-OCR exceeded 180 seconds");
            }
            if (cancelled) return;
            long ms = SystemClock.elapsedRealtime() - start;
            if (out.length() > OUTPUT_MAX || err.length() > OUTPUT_MAX) throw new IOException("Native output exceeded safety limit");
            String raw = new String(Files.readAllBytes(out.toPath()), StandardCharsets.UTF_8);
            int code = child.exitValue();
            boolean complete = code == 0 && !raw.trim().isEmpty();
            ui(() -> {
                if (cancelled) return;
                glmResult.setText("GLM-OCR Q8 — " + ms + " ms (cold start, 4 CPU threads)\n"
                    + (complete ? "" : "INCOMPLETE / FAILED (exit " + code + ")\n") + "\n" + raw);
                status.setText(complete ? "GLM-OCR completed; verify transcription." : "GLM-OCR failed, empty or truncated.");
            });
        } finally {
            Process p = child;
            if (p != null && p.isAlive()) {
                p.destroyForcibly();
                try { p.waitFor(5, TimeUnit.SECONDS); } catch (InterruptedException e) { Thread.currentThread().interrupt(); }
            }
            child = null; out.delete(); err.delete();
        }
    }
    @Override protected void onStop() {
        requestCancel();
        super.onStop();
    }
    @Override protected void onDestroy() {
        destroyed = true; cancelled = true;
        Process p = child; if (p != null) p.destroyForcibly();
        worker.shutdown();
        if (!busy) clearSession(session);
        super.onDestroy();
    }
}
