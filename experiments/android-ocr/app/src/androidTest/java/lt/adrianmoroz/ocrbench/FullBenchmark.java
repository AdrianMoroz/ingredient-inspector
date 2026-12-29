package lt.adrianmoroz.ocrbench;

import android.app.Activity;
import android.app.ActivityManager;
import android.app.Instrumentation;
import android.content.Intent;
import android.graphics.Bitmap;
import android.graphics.Canvas;
import android.graphics.Color;
import android.graphics.Paint;
import android.graphics.RectF;
import android.graphics.Typeface;
import android.os.Bundle;
import android.os.Debug;
import android.os.SystemClock;
import android.widget.Button;
import android.widget.TextView;
import java.io.File;
import java.io.FileOutputStream;
import java.lang.reflect.Field;
import java.lang.reflect.Method;
import java.util.Locale;
import java.util.concurrent.Callable;
import java.util.concurrent.FutureTask;
import java.util.concurrent.TimeUnit;
import java.util.regex.Pattern;

/** Instrumentation only: synthetic input and the actual activity's processing buttons. */
final class FullBenchmark {
    private final Instrumentation test;
    private MainActivity activity;
    private long minAvailable;
    private long maxAppPss;
    private static final long MIB = 1024 * 1024;

    FullBenchmark(Instrumentation test) { this.test = test; }

    private <T> T main(Callable<T> action) throws Exception {
        FutureTask<T> task = new FutureTask<>(action);
        test.runOnMainSync(task);
        return task.get();
    }

    private Field field(String name) throws Exception {
        Field f = MainActivity.class.getDeclaredField(name);
        f.setAccessible(true);
        return f;
    }

    private Object get(String name) throws Exception { return field(name).get(activity); }
    private boolean busy() throws Exception { return main(() -> (Boolean) get("busy")); }
    private String text(String name) throws Exception {
        return main(() -> ((TextView) get(name)).getText().toString());
    }

    private void click(String name) throws Exception {
        main(() -> {
            Button button = (Button) get(name);
            if (button == null || !button.isEnabled() || !button.performClick())
                throw new IllegalStateException("Cannot click " + name);
            return null;
        });
    }

    private void publish(String message) {
        Bundle result = new Bundle();
        result.putString("stream", "\n" + message + "\n");
        test.sendStatus(0, result);
    }

    private Bitmap label(String[] lines) {
        Bitmap bitmap = Bitmap.createBitmap(1000, 240, Bitmap.Config.ARGB_8888);
        Canvas canvas = new Canvas(bitmap);
        canvas.drawColor(Color.WHITE);
        Paint paint = new Paint(Paint.ANTI_ALIAS_FLAG);
        paint.setColor(Color.BLACK);
        paint.setTypeface(Typeface.create("sans-serif", Typeface.NORMAL));
        paint.setTextSize(40);
        for (int i = 0; i < lines.length; i++) canvas.drawText(lines[i], 32, 54 + i * 58, paint);
        return bitmap;
    }

    private void select(Bitmap bitmap) throws Exception {
        if (busy()) throw new IllegalStateException("Previous job not idle");
        File image = (File) main(() -> get("image"));
        try (FileOutputStream stream = new FileOutputStream(image)) {
            if (!bitmap.compress(Bitmap.CompressFormat.PNG, 100, stream))
                throw new IllegalStateException("Cannot encode fixture");
        }
        main(() -> {
            field("bitmap").set(activity, bitmap);
            field("detailBitmap").set(activity, null);
            field("selectedCrop").set(activity, null);
            ((CropPreview) get("preview")).setPhoto(bitmap);
            Method refresh = MainActivity.class.getDeclaredMethod("refresh");
            refresh.setAccessible(true);
            refresh.invoke(activity);
            return null;
        });
    }

    private void sampleMemory() {
        ActivityManager.MemoryInfo info = new ActivityManager.MemoryInfo();
        activity.getSystemService(ActivityManager.class).getMemoryInfo(info);
        minAvailable = Math.min(minAvailable, info.availMem);
        maxAppPss = Math.max(maxAppPss, Debug.getPss());
    }

    private void waitIdle(long limitMs) throws Exception {
        long deadline = SystemClock.elapsedRealtime() + limitMs;
        while (busy()) {
            sampleMemory();
            if (SystemClock.elapsedRealtime() >= deadline) {
                try { click("cancel"); } catch (Exception ignored) {}
                throw new IllegalStateException("Test deadline exceeded");
            }
            SystemClock.sleep(250);
        }
        sampleMemory();
    }

    private boolean has(String output, String ingredient) {
        return Pattern.compile("(?<![\\p{L}\\p{N}])" + Pattern.quote(ingredient) + "(?![\\p{L}\\p{N}])",
            Pattern.CASE_INSENSITIVE | Pattern.UNICODE_CASE).matcher(output).find();
    }

    private boolean recognize(String engine, String fixture, String[] expected, String[] absent) throws Exception {
        minAvailable = Long.MAX_VALUE;
        maxAppPss = 0;
        sampleMemory();
        long started = SystemClock.elapsedRealtime();
        click(engine);
        waitIdle(210_000);
        String status = text("status");
        String output = text(engine.equals("ml") ? "mlResult" : "glmResult");
        boolean ok = status.startsWith(engine.equals("ml") ? "ML Kit completed" : "GLM-OCR completed");
        String[] parts = output.split("\n\n", 2);
        String raw = parts.length == 2 ? parts[1] : "";
        for (String ingredient : expected) ok &= has(raw, ingredient);
        for (String ingredient : absent) ok &= !has(raw, ingredient);
        if (engine.equals("glm")) {
            String diagnostics = text("glmDiagnostics");
            ok &= diagnostics.contains("result=Completed") && diagnostics.contains("first token ms=")
                && !diagnostics.contains("Geraniol") && !diagnostics.contains("Limonene");
            File session = (File) main(() -> get("session"));
            ok &= !new File(session, "glm.stdout").exists() && !new File(session, "glm.stderr").exists()
                && !new File(session, "glm-crop.png").exists();
            publish(diagnostics);
        }
        publish("BENCHMARK " + fixture + " " + engine + " pass=" + ok +
            " wall_ms=" + (SystemClock.elapsedRealtime() - started) +
            " min_system_available_mib=" + minAvailable / MIB + " max_app_pss_kib=" + maxAppPss +
            "\nstatus=" + status + "\n" + output);
        return ok;
    }

    private boolean cropAndQuality() throws Exception {
        Bitmap original = label(new String[]{"INGREDIENTS", "Aqua, Glycerin, Geraniol,",
            "Linalool, Citric Acid.", "Limonene, Benzyl Salicylate"});
        select(original);
        main(() -> {
            field("detailBitmap").set(activity, Bitmap.createScaledBitmap(original, 2000, 480, true));
            field("selectedCrop").set(activity, new RectF(0, 0, 1, .77f));
            return null;
        });
        String[] expected = {"Geraniol", "Linalool"};
        String[] absent = {"Limonene", "Benzyl Salicylate"};
        boolean ok = true;
        for (String engine : new String[]{"ml", "mlDetail", "mlCompare"}) {
            long start = SystemClock.elapsedRealtime();
            click(engine);
            waitIdle(210_000);
            String output = text("mlResult");
            String status = text("status");
            boolean pass = status.startsWith(engine.equals("mlCompare") ? "ML Kit comparison completed" : "ML Kit completed");
            String[] sections = output.split("\n\n");
            if (engine.equals("mlCompare")) {
                pass &= sections.length >= 5;
                if (sections.length >= 5) {
                    for (int i = 1; i <= 3; i++) {
                        for (String ingredient : expected) pass &= has(sections[i], ingredient);
                        for (String ingredient : absent) pass &= !has(sections[i], ingredient);
                    }
                }
            } else {
                pass &= sections.length >= 2 && output.contains(engine.equals("ml") ? "1000 × 185" : "2000 × 370");
                if (sections.length >= 2) {
                    for (String ingredient : expected) pass &= has(sections[1], ingredient);
                    for (String ingredient : absent) pass &= !has(sections[1], ingredient);
                }
            }
            publish("BENCHMARK cropped " + engine + " pass=" + pass + " wall_ms="
                + (SystemClock.elapsedRealtime() - start) + "\n" + status + "\n" + output);
            ok &= pass;
        }
        // Change only the vision thread count; the native worker must report the applied setting.
        main(() -> { ((android.widget.Spinner) get("glmVisionThreads")).setSelection(0); return null; });
        try {
            ok &= recognize("glm", "cropped", expected, absent)
                && text("glmDiagnostics").contains("2000 x 370, selected crop")
                && text("glmDiagnostics").contains("effective vision threads=2")
                && text("glmDiagnostics").contains("resource stop snapshot=not triggered");
        } finally {
            main(() -> { ((android.widget.Spinner) get("glmVisionThreads")).setSelection(1); return null; });
        }
        // Re-select the unmodified fixture for the existing GLM cancellation checks.
        return ok;
    }

    private boolean cancellation() throws Exception {
        click("glm");
        long deadline = SystemClock.elapsedRealtime() + 60_000;
        Process child = null;
        do {
            child = (Process) get("child"); // volatile field; no production test hook
            if (child != null && child.isAlive()) break;
            if (!busy()) break;
            SystemClock.sleep(25);
        } while (SystemClock.elapsedRealtime() < deadline);
        if (child == null || !child.isAlive()) {
            if (busy()) { click("cancel"); waitIdle(30_000); }
            publish("BENCHMARK cancellation pass=false: native child not observed");
            return false;
        }
        click("cancel");
        waitIdle(30_000);
        File session = (File) main(() -> get("session"));
        boolean ok = !child.isAlive() && get("child") == null && text("status").equals("Cancelled.") &&
            !new File(session, "glm.stdout").exists() && !new File(session, "glm.stderr").exists()
            && !new File(session, "glm-crop.png").exists()
            && text("glmResult").contains("INCOMPLETE") && text("glmDiagnostics").contains("result=Cancelled");
        publish("BENCHMARK cancellation pass=" + ok);
        return ok;
    }

    boolean run() throws Exception {
        Intent intent = new Intent(test.getTargetContext(), MainActivity.class);
        intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
        activity = (MainActivity) test.startActivitySync(intent);
        test.waitForIdleSync();
        try {
            if (!MlEngine.available()) throw new IllegalStateException("Full benchmark requires benchmark flavor");
            BarcodeRegression.run();
            boolean ok = true;
            String[][] lines = {
                {"INGREDIENTS", "Aqua, Glycerin, Geraniol,", "Linalool, Citric Acid."},
                {"INGREDIENTS", "Aqua, Limonene,", "Benzyl Salicylate, Ceramide."}
            };
            String[][] expected = {{"Geraniol", "Linalool"}, {"Limonene", "Benzyl Salicylate"}};
            String[][] absent = {{"Limonene", "Benzyl Salicylate"}, {"Geraniol", "Linalool"}};
            for (int i = 0; i < lines.length; i++) {
                select(label(lines[i]));
                ok &= recognize("ml", "label-" + (i + 1), expected[i], absent[i]);
                ok &= recognize("glm", "label-" + (i + 1), expected[i], absent[i]);
            }
            ok &= cropAndQuality();
            select(label(lines[1]));
            ok &= cancellation();
            // A successful post-cancellation run demonstrates the job lock is released.
            ok &= recognize("glm", "post-cancel-label-2", expected[1], absent[1]);
            return ok;
        } finally {
            if (busy()) {
                try { click("cancel"); waitIdle(30_000); } catch (Exception ignored) {}
            }
            main(() -> { activity.finish(); return null; });
        }
    }
}
