package lt.adrianmoroz.ocrbench;
import android.graphics.Bitmap;
final class MlEngine implements AutoCloseable {
    static boolean available() { return false; }
    static boolean isProcessing() { return false; }
    String read(Bitmap bitmap) { throw new UnsupportedOperationException(); }
    @Override public void close() {}
}
