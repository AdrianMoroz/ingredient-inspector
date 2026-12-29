package lt.adrianmoroz.ocrbench;
import android.app.Instrumentation;
import android.app.Activity;
import android.content.Intent;
import android.os.Bundle;
import java.io.File;
import java.util.concurrent.TimeUnit;

public class LabInstrumentation extends Instrumentation {
    private boolean full;
    @Override public void onCreate(Bundle args) {
        super.onCreate(args);
        full = args != null && "full".equals(args.getString("mode"));
        start();
    }
    @Override public void onStart() {
        Bundle result = new Bundle();
        if (full) {
            try {
                boolean ok = new FullBenchmark(this).run();
                result.putString("stream", ok ? "\nLAB_FULL_PASS\n" : "\nLAB_FULL_FAIL: one or more benchmark checks failed\n");
                finish(ok ? Activity.RESULT_OK : Activity.RESULT_CANCELED, result);
            } catch (Throwable e) {
                result.putString("stream", "\nLAB_FULL_FAIL: " + e + "\n");
                finish(Activity.RESULT_CANCELED, result);
            }
            return;
        }
        Activity activity = null;
        Process child = null;
        try {
            BarcodeRegression.run();
            verifyBarcodeScreen();
            Intent intent = new Intent(getTargetContext(), MainActivity.class);
            intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            activity = startActivitySync(intent);
            waitForIdleSync();
            // Both flavors expose the same CPU profile controls and crop selection.
            MainActivity lab = (MainActivity) activity;
            java.util.concurrent.FutureTask<Boolean> controls = new java.util.concurrent.FutureTask<>(() -> {
                java.lang.reflect.Field threads = MainActivity.class.getDeclaredField("glmThreads");
                java.lang.reflect.Field vision = MainActivity.class.getDeclaredField("glmVisionThreads");
                java.lang.reflect.Field timeout = MainActivity.class.getDeclaredField("glmTimeout");
                java.lang.reflect.Field cropStatus = MainActivity.class.getDeclaredField("cropStatus");
                java.lang.reflect.Field export = MainActivity.class.getDeclaredField("exportDiagnostics");
                for (java.lang.reflect.Field f : new java.lang.reflect.Field[]{threads, vision, timeout, cropStatus, export}) f.setAccessible(true);
                android.widget.Spinner t = (android.widget.Spinner) threads.get(lab);
                android.widget.Spinner seconds = (android.widget.Spinner) timeout.get(lab);
                return t.getSelectedItem().equals("4") && ((android.widget.Spinner) vision.get(lab)).getSelectedItem().equals("4")
                    && seconds.getSelectedItem().equals("180")
                    && ((android.widget.TextView) cropStatus.get(lab)).getVisibility() == android.view.View.VISIBLE
                    && !((android.widget.Button) export.get(lab)).isEnabled();
            });
            runOnMainSync(controls);
            if (!controls.get()) throw new AssertionError("GLM controls or default safety settings invalid");
            verifySystemBack(lab);
            // Run geometry and preprocessing checks in both the offline and benchmark builds.
            int[] size = ImageLimits.size(8000, 6000, 4096, 8_000_000);
            if ((long) size[0] * size[1] > 8_000_000 || size[0] > 4096 || size[1] > 4096)
                throw new AssertionError("Image pixel budget failed");
            int[] crop = ImageLimits.crop(100, 200, .25f, .25f, .75f, .75f);
            if (!java.util.Arrays.equals(crop, new int[]{25, 50, 50, 100}))
                throw new AssertionError("Crop coordinate mapping failed");
            try {
                ImageLimits.crop(100, 100, .9f, 0, .1f, 1);
                throw new AssertionError("Invalid crop accepted");
            } catch (IllegalArgumentException expected) {}
            android.graphics.Bitmap fixture = android.graphics.Bitmap.createBitmap(10, 10, android.graphics.Bitmap.Config.ARGB_8888);
            fixture.eraseColor(0xff808080);
            for (boolean sharpen : new boolean[]{false, true}) {
                android.graphics.Bitmap processed = MlImageEnhancement.transform(fixture, sharpen, () -> false);
                if (processed.getPixel(5, 5) != 0xff808080 || fixture.getPixel(5, 5) != 0xff808080)
                    throw new AssertionError("Flat image changed unexpectedly");
                processed.recycle();
            }
            try {
                MlImageEnhancement.transform(fixture, true, () -> true);
                throw new AssertionError("Cancelled enhancement completed");
            } catch (java.io.InterruptedIOException expected) {}
            fixture.recycle();
            File exe = new File(getTargetContext().getApplicationInfo().nativeLibraryDir, "libocrcli.so");
            if (!exe.canExecute()) throw new AssertionError("Native executable unavailable");
            ProcessBuilder pb = new ProcessBuilder(exe.getAbsolutePath(), "--ocr-lab-probe");
            pb.environment().put("OCR_LAB_PARENT_PID", Integer.toString(android.os.Process.myPid()));
            pb.environment().put("OCR_LAB_VISION_THREADS", "8");
            child = pb.start();
            if (!child.waitFor(15, TimeUnit.SECONDS) || child.exitValue() != 0) throw new AssertionError("Native probe failed");
            pb.environment().put("OCR_LAB_VISION_THREADS", "99");
            child = pb.start();
            if (!child.waitFor(15, TimeUnit.SECONDS) || child.exitValue() != 2) throw new AssertionError("Invalid native vision thread count accepted");
            result.putString("stream", "\nLAB_SMOKE_PASS\n");
            finish(Activity.RESULT_OK, result);
        } catch (Throwable e) {
            result.putString("stream", "\nLAB_SMOKE_FAIL: " + e.getMessage() + "\n");
            finish(Activity.RESULT_CANCELED, result);
        } finally {
            if (child != null && child.isAlive()) child.destroyForcibly();
            if (activity != null) activity.finish();
        }
    }
    private void verifySystemBack(MainActivity activity) throws Exception {
        java.lang.reflect.Field field = MainActivity.class.getDeclaredField("notes");
        field.setAccessible(true);
        FieldNotes notes = (FieldNotes) field.get(activity);
        awaitScreen(activity, "inspector-home");
        runOnMainSync(notes::openLab);
        awaitScreen(activity, "inspector-lab");

        // Let the system finish the activity transition before sending a real Back key.
        android.app.UiAutomation device = getUiAutomation();
        device.waitForIdle(500, 10000);
        try (java.io.InputStream result = new android.os.ParcelFileDescriptor.AutoCloseInputStream(
                device.executeShellCommand("input keyevent KEYCODE_BACK"))) {
            if (result.read() != -1) throw new AssertionError("Unexpected output from input keyevent");
        }
        awaitScreen(activity, "inspector-home");
    }

    private void awaitScreen(MainActivity activity, String tag) throws Exception {
        long deadline = android.os.SystemClock.uptimeMillis() + 10000;
        String observed;
        do {
            java.util.concurrent.FutureTask<String> check = new java.util.concurrent.FutureTask<>(() -> {
                if (activity.isFinishing() || activity.isDestroyed()) return "activity closed";
                if (!activity.hasWindowFocus()) return "window lacks focus";
                android.view.View root = activity.findViewById(android.R.id.content);
                android.view.View screen = root.findViewWithTag(tag);
                if (screen == null) return "other screen still attached";
                if (!screen.isShown() || !screen.isLaidOut()) return "layout pending";
                return "ready";
            });
            runOnMainSync(check);
            observed = check.get();
            if ("ready".equals(observed)) return;
            android.os.SystemClock.sleep(50);
        } while (android.os.SystemClock.uptimeMillis() < deadline);
        throw new AssertionError("Expected " + tag + " during system Back test: " + observed);
    }

    /** Smoke-test the actual native screen without granting camera permission or opening the browser. */
    private void verifyBarcodeScreen() throws Exception {
        Intent intent = new Intent(getTargetContext(), BarcodeActivity.class);
        intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
        BarcodeActivity barcode = (BarcodeActivity) startActivitySync(intent);
        try {
            waitForIdleSync();
            java.util.concurrent.FutureTask<Boolean> test = new java.util.concurrent.FutureTask<>(() -> {
                java.lang.reflect.Field codeField = BarcodeActivity.class.getDeclaredField("code");
                java.lang.reflect.Field openField = BarcodeActivity.class.getDeclaredField("open");
                java.lang.reflect.Field currentField = BarcodeActivity.class.getDeclaredField("current");
                for (java.lang.reflect.Field field : new java.lang.reflect.Field[]{codeField, openField, currentField})
                    field.setAccessible(true);
                android.widget.EditText code = (android.widget.EditText) codeField.get(barcode);
                android.widget.Button open = (android.widget.Button) openField.get(barcode);
                boolean ok = currentField.get(barcode) == null && !open.isEnabled();
                code.setText("4006381333932");
                ok &= !open.isEnabled();
                code.setText("4006381333931");
                ok &= open.isEnabled() && currentField.get(barcode) == null;
                code.setText("");
                return ok && !open.isEnabled();
            });
            runOnMainSync(test);
            if (!test.get()) throw new AssertionError("Barcode screen validation failed");
        } finally {
            runOnMainSync(barcode::finish);
            waitForIdleSync();
        }
    }
}
