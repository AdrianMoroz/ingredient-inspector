package lt.adrianmoroz.ocrbench;

import android.app.Activity;
import android.content.Intent;
import android.graphics.Bitmap;
import android.graphics.ImageDecoder;
import android.net.Uri;
import android.os.Bundle;
import android.os.SystemClock;
import android.view.WindowManager;
import android.widget.Button;
import android.widget.ImageView;
import android.widget.LinearLayout;
import android.widget.ScrollView;
import android.widget.TextView;
import com.google.android.gms.tasks.Tasks;
import com.google.mlkit.vision.common.InputImage;
import com.google.mlkit.vision.text.TextRecognition;
import com.google.mlkit.vision.text.latin.TextRecognizerOptions;
import java.io.*;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.security.MessageDigest;
import java.util.ArrayList;
import java.util.List;
import java.util.concurrent.Executors;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.TimeUnit;

public class MainActivity extends Activity {
    private static final String MODEL_HASH = "45bc244a6446aff850521dc41f18bc8d7105ad5f0c2c8c28af04e7cc4f4d50b1";
    private static final String VISION_HASH = "9c4b58e33e316ed142eb5dcb41abec3844d3e6e5dc361ffb782c3fa9d175141f";
    private static final int PHOTO = 1, MODEL = 2, VISION = 3;
    private final ExecutorService worker = Executors.newSingleThreadExecutor();
    private final List<Button> actions = new ArrayList<>();
    private TextView status, models, mlResult, glmResult;
    private ImageView preview;
    private Button cancel, ml, glm;
    private Bitmap bitmap;
    private File image, model, projector;
    private volatile Process child;
    private volatile boolean cancelled, destroyed;
    private boolean busy = false;

    @Override public void onCreate(Bundle b) {
        super.onCreate(b);
        image = new File(getCacheDir(), "input.png");
        model = new File(getFilesDir(), "glm-q8.gguf");
        projector = new File(getFilesDir(), "glm-vision-q8.gguf");
        image.delete();
        ScrollView scroll = new ScrollView(this);
        scroll.setClipToPadding(false);
        LinearLayout layout = new LinearLayout(this);
        layout.setOrientation(LinearLayout.VERTICAL);
        layout.setPadding(24, 70, 24, 48);
        scroll.addView(layout);
        setContentView(scroll);
        TextView title = label(layout, "Ingredient OCR Lab");
        title.setTextSize(25);
        label(layout, "Experimental benchmark only. No allergy safety verdict. Use airplane mode for ML Kit privacy testing.");
        status = label(layout, "Select a cropped ingredient photograph.");
        button(layout, "Select photo", () -> pick(PHOTO, "image/*"));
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
        ml = button(layout, "Run Google ML Kit", () -> start("Running ML Kit…", this::runMl));
        glm = button(layout, "Run GLM-OCR Q8 (CPU)", () -> start("Running GLM-OCR…", this::runGlm));
        cancel = new Button(this);
        cancel.setText("Cancel current task");
        cancel.setEnabled(false);
        cancel.setOnClickListener(v -> {
            cancelled = true;
            Process p = child;
            if (p != null) p.destroyForcibly();
            status.setText("Cancelling…");
        });
        layout.addView(cancel);
        mlResult = label(layout, "ML Kit: not run");
        mlResult.setTextIsSelectable(true);
        glmResult = label(layout, "GLM-OCR: not run");
        glmResult.setTextIsSelectable(true);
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
        models.setText("Verified model: " + (model.isFile() ? "imported" : "missing") +
            "\nVerified vision file: " + (projector.isFile() ? "imported" : "missing"));
        for (Button b : actions) b.setEnabled(!busy);
        ml.setEnabled(!busy && bitmap != null);
        glm.setEnabled(!busy && bitmap != null && model.isFile() && projector.isFile());
        cancel.setEnabled(busy);
    }
    private void pick(int code, String mime) {
        Intent i = new Intent(Intent.ACTION_OPEN_DOCUMENT);
        i.addCategory(Intent.CATEGORY_OPENABLE);
        i.setType(mime);
        startActivityForResult(i, code);
    }
    @Override protected void onActivityResult(int request, int result, Intent data) {
        super.onActivityResult(request, result, data);
        if (result != RESULT_OK || data == null || data.getData() == null) return;
        Uri uri = data.getData();
        if (request == PHOTO) {
            start("Preparing identical image for both engines…", () -> {
                Bitmap next = ImageDecoder.decodeBitmap(ImageDecoder.createSource(getContentResolver(), uri),
                    (decoder, info, source) -> {
                        int w = info.getSize().getWidth(), h = info.getSize().getHeight();
                        double scale = Math.min(1.0, 2048.0 / Math.max(w, h));
                        decoder.setTargetSize(Math.max(1, (int)(w * scale)), Math.max(1, (int)(h * scale)));
                        decoder.setAllocator(ImageDecoder.ALLOCATOR_SOFTWARE);
                    });
                try (OutputStream out = new FileOutputStream(image)) {
                    if (!next.compress(Bitmap.CompressFormat.PNG, 100, out)) throw new IOException("Image encode failed");
                }
                ui(() -> {
                    bitmap = next;
                    preview.setImageBitmap(next);
                    mlResult.setText("ML Kit: not run"); glmResult.setText("GLM-OCR: not run");
                    status.setText("Image ready: " + next.getWidth() + " × " + next.getHeight());
                });
            });
        } else if (request == MODEL || request == VISION) {
            start("Copying and verifying model (may take a while)…",
                () -> importVerified(uri, request == MODEL ? model : projector,
                    request == MODEL ? MODEL_HASH : VISION_HASH, request == MODEL ? 1_100_000_000L : 600_000_000L));
        }
    }
    @FunctionalInterface interface Job { void run() throws Exception; }
    private void ui(Runnable r) { runOnUiThread(() -> { if (!destroyed) r.run(); }); }
    private void start(String message, Job job) {
        if (busy) return;
        busy = true; cancelled = false; status.setText(message); refresh();
        getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
        worker.submit(() -> {
            try { job.run(); }
            catch (Exception e) {
                ui(() -> status.setText(cancelled ? "Cancelled." : "Failed: " + e.getMessage()));
            } finally {
                ui(() -> {
                    busy = false;
                    if (cancelled) status.setText("Cancelled.");
                    getWindow().clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
                    refresh();
                });
            }
        });
    }
    private void importVerified(Uri uri, File target, String expected, long max) throws Exception {
        File tmp = new File(target.getParentFile(), target.getName() + ".partial");
        try {
            MessageDigest digest = MessageDigest.getInstance("SHA-256");
            long total = 0;
            try (InputStream in = getContentResolver().openInputStream(uri);
                 OutputStream out = new BufferedOutputStream(new FileOutputStream(tmp))) {
                if (in == null) throw new IOException("Cannot open selected file");
                byte[] buf = new byte[1024 * 1024];
                int n;
                while ((n = in.read(buf)) != -1) {
                    if (cancelled) throw new IOException("Cancelled");
                    total += n;
                    if (total > max) throw new IOException("File larger than expected");
                    digest.update(buf, 0, n); out.write(buf, 0, n);
                }
            }
            StringBuilder hex = new StringBuilder();
            for (byte b : digest.digest()) hex.append(String.format(java.util.Locale.ROOT, "%02x", b & 0xff));
            if (!expected.equals(hex.toString())) throw new IOException("SHA-256 mismatch; select the documented GGUF file");
            if (cancelled || !tmp.renameTo(target)) throw new IOException("Model not saved");
            ui(() -> status.setText("Model verified and imported."));
        } finally { tmp.delete(); }
    }
    private void runMl() throws Exception {
        long start = SystemClock.elapsedRealtime();
        String text;
        try (var recognizer = TextRecognition.getClient(TextRecognizerOptions.DEFAULT_OPTIONS)) {
            text = Tasks.await(recognizer.process(InputImage.fromBitmap(bitmap, 0)), 120, TimeUnit.SECONDS).getText();
        }
        long ms = SystemClock.elapsedRealtime() - start;
        if (!cancelled) ui(() -> {
            mlResult.setText("ML Kit — " + ms + " ms (includes initialization)\n\n" + text);
            status.setText("ML Kit completed.");
        });
    }
    private void runGlm() throws Exception {
        File exe = new File(getApplicationInfo().nativeLibraryDir, "libocrcli.so");
        if (!exe.canExecute()) throw new IOException("Native benchmark executable unavailable");
        File out = new File(getCacheDir(), "glm.stdout"), err = new File(getCacheDir(), "glm.stderr");
        long start = SystemClock.elapsedRealtime();
        try {
            ProcessBuilder pb = new ProcessBuilder(exe.getAbsolutePath(),
                "-m", model.getAbsolutePath(), "--mmproj", projector.getAbsolutePath(),
                "--image", image.getAbsolutePath(), "-p", "Text Recognition:",
                "-c", "4096", "-n", "1024", "-t", "4", "-ngl", "0", "--temp", "0", "--log-disable");
            pb.redirectOutput(out); pb.redirectError(err);
            child = pb.start();
            if (cancelled) child.destroyForcibly();
            if (!child.waitFor(180, TimeUnit.SECONDS)) {
                child.destroyForcibly(); child.waitFor(5, TimeUnit.SECONDS);
                throw new IOException("GLM-OCR exceeded 180 seconds");
            }
            long ms = SystemClock.elapsedRealtime() - start;
            if (!cancelled) {
                if (out.length() > 262144) throw new IOException("Unexpectedly large output");
                String raw = new String(Files.readAllBytes(out.toPath()), StandardCharsets.UTF_8);
                int code = child.exitValue();
                ui(() -> {
                    glmResult.setText("GLM-OCR Q8 — " + ms + " ms (cold start, 4 CPU threads)\n"
                        + (code == 0 ? "" : "INCOMPLETE / FAILED (exit " + code + ")\n") + "\n" + raw);
                    status.setText(code == 0 ? "GLM-OCR completed; verify transcription." : "GLM-OCR failed or output truncated.");
                });
            }
        } finally {
            Process p = child; if (p != null && p.isAlive()) p.destroyForcibly();
            child = null; out.delete(); err.delete();
        }
    }
    @Override protected void onDestroy() {
        destroyed = true; cancelled = true;
        Process p = child; if (p != null) p.destroyForcibly();
        worker.shutdownNow();
        if (image != null) image.delete();
        super.onDestroy();
    }
}
