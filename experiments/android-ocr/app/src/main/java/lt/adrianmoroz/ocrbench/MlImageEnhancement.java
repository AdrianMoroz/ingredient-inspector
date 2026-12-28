package lt.adrianmoroz.ocrbench;

import android.graphics.Bitmap;

/** Conservative global luminance stretch; never modifies the original. */
final class MlImageEnhancement {
    private static int luminance(int p) {
        return (77 * ((p >>> 16) & 255) + 150 * ((p >>> 8) & 255) + 29 * (p & 255)) >>> 8;
    }

    static Bitmap contrast(Bitmap source) {
        int w = source.getWidth(), h = source.getHeight();
        int[] row = new int[w], histogram = new int[256];
        for (int y = 0; y < h; y++) {
            source.getPixels(row, 0, w, 0, y, w, 1);
            for (int p : row) histogram[luminance(p)]++;
        }
        long cutoff = (long) w * h / 100;
        int low = 0, high = 255;
        long count = 0;
        while (low < 255 && count + histogram[low] <= cutoff) count += histogram[low++];
        count = 0;
        while (high > low && count + histogram[high] <= cutoff) count += histogram[high--];
        Bitmap result = Bitmap.createBitmap(w, h, Bitmap.Config.ARGB_8888);
        for (int y = 0; y < h; y++) {
            source.getPixels(row, 0, w, 0, y, w, 1);
            for (int x = 0; x < w; x++) {
                int p = row[x], l = luminance(p);
                int v = high - low < 32 ? l : Math.max(0, Math.min(255, (l - low) * 255 / (high - low)));
                row[x] = (p & 0xff000000) | (v << 16) | (v << 8) | v;
            }
            result.setPixels(row, 0, w, 0, y, w, 1);
        }
        return result;
    }
}
