package lt.adrianmoroz.ocrbench;

import java.io.*;
import java.nio.file.*;
import java.security.*;
import java.util.Locale;
import java.util.function.BooleanSupplier;

final class ModelFiles {
    static final String GLM_MODEL_HASH = "45bc244a6446aff850521dc41f18bc8d7105ad5f0c2c8c28af04e7cc4f4d50b1";
    static final String GLM_VISION_HASH = "9c4b58e33e316ed142eb5dcb41abec3844d3e6e5dc361ffb782c3fa9d175141f";
    static final long GLM_MODEL_MAX = 1_100_000_000L, GLM_VISION_MAX = 600_000_000L;
    static final long MIB = 1024L * 1024L;
    static final long RESERVE = 512 * MIB;
    static void requireSpace(File dir, long bytes) throws IOException {
        if (dir.getUsableSpace() < bytes + RESERVE) throw new IOException("Not enough free storage; keep at least 512 MiB free after import.");
    }
    static void copyVerified(InputStream input, File target, String expected, long max,
                             BooleanSupplier cancelled) throws IOException, NoSuchAlgorithmException {
        File tmp = Files.createTempFile(target.getParentFile().toPath(), target.getName() + "-", ".partial").toFile();
        try {
            requireSpace(target.getParentFile(), max);
            MessageDigest digest = MessageDigest.getInstance("SHA-256");
            long total = 0;
            try (OutputStream out = new BufferedOutputStream(new FileOutputStream(tmp))) {
                byte[] buf = new byte[1024 * 1024];
                int n;
                while ((n = input.read(buf)) != -1) {
                    if (cancelled.getAsBoolean()) throw new InterruptedIOException("Cancelled");
                    total += n;
                    if (total > max) throw new IOException("File larger than expected");
                    requireSpace(target.getParentFile(), n);
                    digest.update(buf, 0, n);
                    out.write(buf, 0, n);
                }
            }
            if (cancelled.getAsBoolean()) throw new InterruptedIOException("Cancelled");
            if (!expected.equals(hex(digest.digest()))) throw new IOException("SHA-256 mismatch; select the documented GGUF file");
            Files.move(tmp.toPath(), target.toPath(), StandardCopyOption.ATOMIC_MOVE, StandardCopyOption.REPLACE_EXISTING);
        } finally { Files.deleteIfExists(tmp.toPath()); }
    }
    static String hash(File file, BooleanSupplier cancelled, long max) throws IOException, NoSuchAlgorithmException {
        MessageDigest digest = MessageDigest.getInstance("SHA-256");
        long total = 0;
        try (InputStream input = new BufferedInputStream(new FileInputStream(file))) {
            byte[] buf = new byte[1024 * 1024];
            int n;
            while ((n = input.read(buf)) != -1) {
                if (cancelled.getAsBoolean()) throw new InterruptedIOException("Cancelled");
                total += n;
                if (total > max) throw new IOException("Invalid model size");
                digest.update(buf, 0, n);
            }
        }
        return hex(digest.digest());
    }
    private static String hex(byte[] bytes) {
        StringBuilder s = new StringBuilder();
        for (byte b : bytes) s.append(String.format(Locale.ROOT, "%02x", b & 0xff));
        return s.toString();
    }
}
