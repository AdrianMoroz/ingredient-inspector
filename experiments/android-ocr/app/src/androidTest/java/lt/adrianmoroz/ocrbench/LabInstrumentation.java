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
            Intent intent = new Intent(getTargetContext(), MainActivity.class);
            intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            activity = startActivitySync(intent);
            waitForIdleSync();
            File exe = new File(getTargetContext().getApplicationInfo().nativeLibraryDir, "libocrcli.so");
            if (!exe.canExecute()) throw new AssertionError("Native executable unavailable");
            ProcessBuilder pb = new ProcessBuilder(exe.getAbsolutePath(), "--ocr-lab-probe");
            pb.environment().put("OCR_LAB_PARENT_PID", Integer.toString(android.os.Process.myPid()));
            child = pb.start();
            if (!child.waitFor(15, TimeUnit.SECONDS) || child.exitValue() != 0) throw new AssertionError("Native probe failed");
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
}
