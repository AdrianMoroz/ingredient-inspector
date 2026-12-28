package lt.adrianmoroz.ocrbench;

import com.google.zxing.*;
import com.google.zxing.common.HybridBinarizer;
import com.google.zxing.multi.GenericMultipleBarcodeReader;
import com.google.zxing.oned.UPCEReader;
import java.util.*;

/** Local decoder for retail codes only. No URLs, QR codes or network calls. */
final class RetailDecoder {
    static boolean validGtin(String code) {
        if (code == null || !code.matches("(?:[0-9]{8}|[0-9]{12}|[0-9]{13}|[0-9]{14})")) return false;
        int sum = 0;
        for (int i = code.length() - 2, weight = 3; i >= 0; i--, weight = 4 - weight)
            sum += (code.charAt(i) - '0') * weight;
        return (10 - sum % 10) % 10 == code.charAt(code.length() - 1) - '0';
    }

    static String retail(String code, BarcodeFormat format) {
        if (code == null) return null;
        if (format == BarcodeFormat.UPC_E) {
            if (!code.matches("[01][0-9]{7}")) return null;
            // Expand the compressed UPC-E before checking the UPC-A check digit.
            code = UPCEReader.convertUPCEtoUPCA(code);
            format = BarcodeFormat.UPC_A;
        }
        int length = format == BarcodeFormat.EAN_13 ? 13 : format == BarcodeFormat.EAN_8 ? 8 :
            format == BarcodeFormat.UPC_A ? 12 : 0;
        return code.length() == length && validGtin(code) ? code : null;
    }

    static List<String> decode(byte[] luminance, int w, int h, boolean thorough) {
        if (w <= 0 || h <= 0 || (long) w * h > 8_000_000L || luminance.length < (long) w * h)
            return Collections.emptyList();
        EnumMap<DecodeHintType, Object> hints = new EnumMap<>(DecodeHintType.class);
        hints.put(DecodeHintType.POSSIBLE_FORMATS, Arrays.asList(BarcodeFormat.EAN_13,
            BarcodeFormat.EAN_8, BarcodeFormat.UPC_A, BarcodeFormat.UPC_E));
        hints.put(DecodeHintType.TRY_HARDER, Boolean.TRUE);
        hints.put(DecodeHintType.ALSO_INVERTED, Boolean.TRUE);
        Luma source = new Luma(luminance, w, h, 0, 0, w, h);
        LinkedHashMap<String, String> codes = new LinkedHashMap<>();
        MultiFormatReader reader = new MultiFormatReader();
        try {
            BinaryBitmap image = new BinaryBitmap(new HybridBinarizer(source));
            Result[] results;
            if (thorough) {
                results = new GenericMultipleBarcodeReader(reader).decodeMultiple(image, hints);
            } else {
                results = new Result[]{reader.decode(image, hints)};
            }
            for (Result result : results) {
                String code = retail(result.getText(), result.getBarcodeFormat());
                if (code == null) continue;
                String key = ("00000000000000" + code).substring(code.length());
                String existing = codes.get(key);
                if (existing == null || code.length() > existing.length()) codes.put(key, code);
                if (codes.size() >= 8) break;
            }
        } catch (NotFoundException ignored) {
            // No valid retail code, never a product verdict.
        } finally {
            reader.reset();
        }
        return new ArrayList<>(codes.values());
    }

    /** Rotation and crop support for codes photographed sideways; only luma is retained. */
    private static final class Luma extends LuminanceSource {
        private final byte[] data;
        private final int stride, sourceHeight, left, top;
        Luma(byte[] data, int stride, int sourceHeight, int left, int top, int w, int h) {
            super(w, h);
            this.data = data; this.stride = stride; this.sourceHeight = sourceHeight;
            this.left = left; this.top = top;
        }
        @Override public byte[] getRow(int y, byte[] row) {
            if (y < 0 || y >= getHeight()) throw new IllegalArgumentException("Invalid row");
            int w = getWidth();
            if (row == null || row.length < w) row = new byte[w];
            System.arraycopy(data, (top + y) * stride + left, row, 0, w);
            return row;
        }
        @Override public byte[] getMatrix() {
            int w = getWidth(), h = getHeight();
            if (w == stride && h == sourceHeight && data.length == w * h) return data;
            byte[] copy = new byte[w * h];
            for (int y = 0; y < h; y++)
                System.arraycopy(data, (top + y) * stride + left, copy, y * w, w);
            return copy;
        }
        @Override public boolean isCropSupported() { return true; }
        @Override public LuminanceSource crop(int x, int y, int w, int h) {
            if (x < 0 || y < 0 || w <= 0 || h <= 0 || x + w > getWidth() || y + h > getHeight())
                throw new IllegalArgumentException("Invalid crop");
            return new Luma(data, stride, sourceHeight, left + x, top + y, w, h);
        }
        @Override public boolean isRotateSupported() { return true; }
        @Override public LuminanceSource rotateCounterClockwise() {
            int w = getWidth(), h = getHeight();
            byte[] out = new byte[w * h];
            for (int y = 0; y < h; y++)
                for (int x = 0; x < w; x++)
                    out[(w - 1 - x) * h + y] = data[(top + y) * stride + left + x];
            return new Luma(out, h, w, 0, 0, h, w);
        }
    }
}
