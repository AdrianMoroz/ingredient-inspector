package lt.adrianmoroz.ocrbench;

import android.graphics.Bitmap;
import java.io.InterruptedIOException;
import java.util.function.BooleanSupplier;

/** Two independent, conservative variants; no changes to the original. */
final class MlImageEnhancement {
    private static int luminance(int p) {
        return (77 * ((p >>> 16) & 255) + 150 * ((p >>> 8) & 255) + 29 * (p & 255)) >>> 8;
    }
    private static int clamp(int n) { return Math.max(0, Math.min(255, n)); }
    private static void check(BooleanSupplier cancelled) throws InterruptedIOException {
        if (cancelled.getAsBoolean()) throw new InterruptedIOException("Cancelled");
    }

    static Bitmap transform(Bitmap source, boolean sharpen, BooleanSupplier cancelled) throws InterruptedIOException {
        int w = source.getWidth(), h = source.getHeight();
        int[] row = new int[w], histogram = new int[256];
        int low = 0, high = 255;
        if (!sharpen) {
            for (int y = 0; y < h; y++) {
                check(cancelled);
                source.getPixels(row, 0, w, 0, y, w, 1);
                for (int p : row) histogram[luminance(p)]++;
            }
            long cutoff = (long) w * h / 100, count = 0;
            while (low < 255 && count + histogram[low] <= cutoff) count += histogram[low++];
            count = 0;
            while (high > low && count + histogram[high] <= cutoff) count += histogram[high--];
        }
        Bitmap result = Bitmap.createBitmap(w, h, Bitmap.Config.ARGB_8888);
        int[] above = new int[w], below = new int[w], output = new int[w];
        boolean complete = false;
        try {
            for (int y = 0; y < h; y++) {
                check(cancelled);
                source.getPixels(row, 0, w, 0, y, w, 1);
                if (sharpen) {
                    source.getPixels(above, 0, w, 0, Math.max(0, y - 1), w, 1);
                    source.getPixels(below, 0, w, 0, Math.min(h - 1, y + 1), w, 1);
                }
                for (int x = 0; x < w; x++) {
                    int p = row[x], l = luminance(p), v;
                    if (sharpen) {
                        int neighbors = luminance(row[Math.max(0, x - 1)]) + luminance(row[Math.min(w - 1, x + 1)])
                            + luminance(above[x]) + luminance(below[x]);
                        // Half-strength unsharp mask; preserve broad luminance.
                        v = clamp(l + (4 * l - neighbors) / 8);
                    } else {
                        v = high - low < 32 ? l : clamp((l - low) * 255 / (high - low));
                    }
                    output[x] = (p & 0xff000000) | (v << 16) | (v << 8) | v;
                }
                result.setPixels(output, 0, w, 0, y, w, 1);
            }
            complete = true;
            return result;
        } finally {
            if (!complete) result.recycle();
        }
    }
}
