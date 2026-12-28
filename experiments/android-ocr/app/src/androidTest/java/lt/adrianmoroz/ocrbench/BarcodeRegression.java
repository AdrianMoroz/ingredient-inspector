package lt.adrianmoroz.ocrbench;

import com.google.zxing.BarcodeFormat;
import com.google.zxing.MultiFormatWriter;
import com.google.zxing.EncodeHintType;
import java.util.Map;
import com.google.zxing.common.BitMatrix;
import java.util.Arrays;
import java.util.List;

final class BarcodeRegression {
    private static byte[] image(BitMatrix bits) {
        byte[] luma = new byte[bits.getWidth()*bits.getHeight()];
        for (int y = 0; y < bits.getHeight(); y++)
            for (int x = 0; x < bits.getWidth(); x++)
                luma[y*bits.getWidth()+x] = bits.get(x, y) ? 0 : (byte)255;
        return luma;
    }

    static void run() throws Exception {
        if (!RetailDecoder.validGtin("4006381333931") || RetailDecoder.validGtin("4006381333932"))
            throw new AssertionError("GTIN validation");
        if (!"042100005264".equals(RetailDecoder.retail("04252614", BarcodeFormat.UPC_E))
            || RetailDecoder.retail("04252615", BarcodeFormat.UPC_E) != null)
            throw new AssertionError("UPC-E expansion/validation");
        for (String code : new String[]{"4006381333931", "96385074", "036000291452", "04252614"}) {
            BarcodeFormat format = code.length() == 13 ? BarcodeFormat.EAN_13 : code.length() == 12 ? BarcodeFormat.UPC_A :
                code.equals("04252614") ? BarcodeFormat.UPC_E : BarcodeFormat.EAN_8;
            BitMatrix bits = new MultiFormatWriter().encode(code, format, 800, 280, Map.of(EncodeHintType.MARGIN, 30));
            byte[] luma = image(bits);
            String expected = RetailDecoder.retail(code, format);
            List<String> results = RetailDecoder.decode(luma, bits.getWidth(), bits.getHeight(), true);
            // UPC-A may be decoded as zero-prefixed EAN-13; equivalent GTIN is fine.
            String key = ("00000000000000" + expected).substring(expected.length());
            if (results.stream().noneMatch(r -> ("00000000000000" + r).substring(r.length()).equals(key)))
                throw new AssertionError("Missing retail code " + code + ": " + results);
            byte[] rotated = new byte[luma.length];
            for (int y = 0; y < bits.getHeight(); y++)
                for (int x = 0; x < bits.getWidth(); x++)
                    rotated[x*bits.getHeight() + bits.getHeight()-1-y] = luma[y*bits.getWidth()+x];
            if (RetailDecoder.decode(rotated, bits.getHeight(), bits.getWidth(), false).isEmpty())
                throw new AssertionError("Rotated code not decoded: " + code);
        }
        BitMatrix first = new MultiFormatWriter().encode("4006381333931", BarcodeFormat.EAN_13, 800, 280, Map.of(EncodeHintType.MARGIN, 30));
        BitMatrix second = new MultiFormatWriter().encode("5901234123457", BarcodeFormat.EAN_13, 800, 280, Map.of(EncodeHintType.MARGIN, 30));
        byte[] multiple = new byte[1600 * 280];
        byte[] a = image(first), b = image(second);
        for (int y = 0; y < 280; y++) {
            System.arraycopy(a, y * 800, multiple, y * 1600, 800);
            System.arraycopy(b, y * 800, multiple, y * 1600 + 800, 800);
        }
        List<String> candidates = RetailDecoder.decode(multiple, 1600, 280, true);
        if (!candidates.contains("4006381333931") || !candidates.contains("5901234123457"))
            throw new AssertionError("Multiple distinct codes not retained: " + candidates);
        byte[] blank = new byte[640*480];
        Arrays.fill(blank, (byte)255);
        if (!RetailDecoder.decode(blank, 640, 480, true).isEmpty())
            throw new AssertionError("Blank photo produced a barcode");
        BitMatrix qr = new MultiFormatWriter().encode("https://example.com/", BarcodeFormat.QR_CODE, 400, 400);
        if (!RetailDecoder.decode(image(qr), 400, 400, true).isEmpty())
            throw new AssertionError("QR code was treated as a retail barcode");
    }

    public static void main(String[] args) throws Exception { run(); System.out.println("Barcode regression passed"); }
}
