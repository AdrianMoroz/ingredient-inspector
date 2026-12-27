package lt.adrianmoroz.ocrbench;
import java.io.*;
import java.nio.file.*;
import java.security.*;
import java.util.HexFormat;

public class ModelFilesTest {
    interface Checked { void run() throws Exception; }
    private static void rejects(Checked task) throws Exception {
        try { task.run(); } catch (IOException expected) { return; }
        throw new AssertionError("Expected IOException");
    }
    public static void main(String[] args) throws Exception {
        Path dir = Files.createTempDirectory("ocr-model-test");
        File target = dir.resolve("model.gguf").toFile();
        byte[] bytes = "synthetic test data".getBytes(java.nio.charset.StandardCharsets.UTF_8);
        String hash = HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(bytes));
        try {
            ModelFiles.copyVerified(new ByteArrayInputStream(bytes), target, hash, 128, () -> false);
            if (!hash.equals(ModelFiles.hash(target, () -> false, 128))) throw new AssertionError("Digest mismatch");
            rejects(() -> ModelFiles.copyVerified(new ByteArrayInputStream(new byte[]{1}), target, hash, 128, () -> false));
            rejects(() -> ModelFiles.copyVerified(new ByteArrayInputStream(bytes), target, hash, 1, () -> false));
            rejects(() -> ModelFiles.copyVerified(new ByteArrayInputStream(bytes), target, hash, 128, () -> true));
            rejects(() -> ModelFiles.hash(target, () -> true, 128));
            if (!hash.equals(ModelFiles.hash(target, () -> false, 128))) throw new AssertionError("Previous model corrupted");
            try (var files = Files.list(dir)) {
                if (files.count() != 1) throw new AssertionError("Temporary files left behind");
            }
            System.out.println("Model import: valid, wrong digest, oversize, cancelled, previous file preserved, cleanup passed.");
        } finally { Files.deleteIfExists(target.toPath()); Files.deleteIfExists(dir); }
    }
}
