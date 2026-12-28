package lt.adrianmoroz.ocrbench;

/** Pure geometry shared by preview, original and enhanced readings. */
final class ImageLimits {
    static int[] size(int width, int height, int edge, long pixels) {
        if (width <= 0 || height <= 0 || edge <= 0 || pixels <= 0)
            throw new IllegalArgumentException("Invalid image dimensions");
        double scale = Math.min(1.0, Math.min((double) edge / Math.max(width, height),
            Math.sqrt((double) pixels / ((long) width * height))));
        return new int[]{Math.max(1, (int) (width * scale)), Math.max(1, (int) (height * scale))};
    }

    static int[] crop(int w, int h, float left, float top, float right, float bottom) {
        if (w <= 0 || h <= 0 || !(left >= 0 && top >= 0 && right <= 1 && bottom <= 1
            && left < right && top < bottom)) throw new IllegalArgumentException("Invalid crop");
        int x = Math.min(w - 1, (int) Math.floor((double) left * w));
        int y = Math.min(h - 1, (int) Math.floor((double) top * h));
        int endX = Math.min(w, Math.max(x + 1, (int) Math.ceil((double) right * w)));
        int endY = Math.min(h, Math.max(y + 1, (int) Math.ceil((double) bottom * h)));
        return new int[]{x, y, endX - x, endY - y};
    }
}
