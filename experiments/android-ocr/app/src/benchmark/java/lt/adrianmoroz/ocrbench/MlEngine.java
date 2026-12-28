package lt.adrianmoroz.ocrbench;

import android.graphics.Bitmap;
import com.google.android.gms.tasks.Task;
import com.google.android.gms.tasks.Tasks;
import com.google.mlkit.vision.common.InputImage;
import com.google.mlkit.vision.text.Text;
import com.google.mlkit.vision.text.TextRecognition;
import com.google.mlkit.vision.text.TextRecognizer;
import com.google.mlkit.vision.text.latin.TextRecognizerOptions;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicBoolean;

/** One recognizer per job, reused across variants. Never overlap native requests. */
final class MlEngine implements AutoCloseable {
    private static final AtomicBoolean ACTIVE = new AtomicBoolean();
    private final TextRecognizer recognizer;
    private Task<Text> pending;
    // Keep the input alive even if the wait times out.
    private Bitmap pendingInput;

    static boolean available() { return true; }
    static boolean isProcessing() { return ACTIVE.get(); }

    MlEngine() {
        if (!ACTIVE.compareAndSet(false, true)) throw new IllegalStateException("Previous ML Kit job still stopping");
        try {
            recognizer = TextRecognition.getClient(TextRecognizerOptions.DEFAULT_OPTIONS);
        } catch (RuntimeException | Error e) {
            ACTIVE.set(false);
            throw e;
        }
    }

    String read(Bitmap bitmap) throws Exception {
        pendingInput = bitmap;
        pending = recognizer.process(InputImage.fromBitmap(bitmap, 0));
        String text = Tasks.await(pending, 120, TimeUnit.SECONDS).getText();
        pendingInput = null;
        pending = null;
        return text;
    }

    @Override public void close() {
        if (pending != null && !pending.isComplete()) {
            pending.addOnCompleteListener(Runnable::run, task -> release());
        } else {
            release();
        }
    }

    private void release() {
        try {
            recognizer.close();
        } finally {
            pendingInput = null;
            pending = null;
            ACTIVE.set(false);
        }
    }
}
