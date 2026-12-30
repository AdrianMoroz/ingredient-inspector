package lt.adrianmoroz.ocrbench;

import android.app.ActivityManager;
import android.content.Context;
import android.graphics.Bitmap;
import android.graphics.RectF;
import android.os.PowerManager;
import android.os.SystemClock;
import java.io.*;
import java.util.ArrayList;
import java.util.List;
import java.util.concurrent.TimeUnit;

/** One cold GLM inference run. The caller owns the background job and UI lifecycle. */
final class GlmRunner {
    private static final long MIB = ModelFiles.MIB;
    private final Context context;
    private final File session, image, model, projector;
    private final Bitmap bitmap, detailBitmap;
    private final RectF selectedCrop;
    private final Callbacks callbacks;

    interface Callbacks {
        boolean cancelled();
        String cancelReason();
        void childChanged(Process process);
        void progress(String state, String report, String raw);
        void finished(boolean complete, String outcome, String reading, String report);
    }

    GlmRunner(Context context, File session, File image, File model, File projector,
              Bitmap bitmap, Bitmap detailBitmap, RectF selectedCrop, Callbacks callbacks) {
        this.context = context;
        this.session = session;
        this.image = image;
        this.model = model;
        this.projector = projector;
        this.bitmap = bitmap;
        this.detailBitmap = detailBitmap;
        this.selectedCrop = selectedCrop;
        this.callbacks = callbacks;
    }

    private final class GlmRun {
        final GlmProfile profile;
        final long started = SystemClock.elapsedRealtime();
        final GlmProfile.NativeProgress nativeProgress = new GlmProfile.NativeProgress();
        String phase = "Verifying model hashes", input = "not prepared";
        long lastUpdate = -1000, preflightMs = -1, hashMs = -1, nativeStarted = -1, nativeMs = -1;
        long minMemory = Long.MAX_VALUE;
        int maxThermal = -1;
        GlmProfile.ResourceSnapshot firstSnapshot;
        String stopSnapshot = "not triggered";
        GlmRun(GlmProfile profile) { this.profile = profile; }
        GlmProfile.ResourceSnapshot sample() {
            ActivityManager.MemoryInfo info = new ActivityManager.MemoryInfo();
            context.getSystemService(ActivityManager.class).getMemoryInfo(info);
            int thermal = context.getSystemService(PowerManager.class).getCurrentThermalStatus();
            GlmProfile.ResourceSnapshot snapshot = new GlmProfile.ResourceSnapshot(
                info.availMem, info.totalMem, info.threshold, info.lowMemory, thermal);
            if (firstSnapshot == null) firstSnapshot = snapshot;
            minMemory = Math.min(minMemory, info.availMem / MIB);
            maxThermal = Math.max(maxThermal, thermal);
            return snapshot;
        }
        void guard(boolean initial) throws IOException {
            GlmProfile.ResourceSnapshot snapshot = sample();
            if (snapshot.stopsForMemory(initial)) {
                stopSnapshot = "memory; " + snapshot.report(initial) + "; phase=" + phase;
                throw new IOException(context.getString(R.string.glm_low_memory));
            }
            if (snapshot.thermal >= PowerManager.THERMAL_STATUS_MODERATE) {
                stopSnapshot = "thermal; " + snapshot.report(initial) + "; phase=" + phase;
                throw new IOException(context.getString(R.string.thermal_stop));
            }
            if (callbacks.cancelled()) throw new InterruptedIOException(context.getString(R.string.cancelled));
        }
        void tick(String raw) {
            long now = SystemClock.elapsedRealtime();
            if (now - lastUpdate < 1000) return;
            lastUpdate = now;
            sample();
            String report = report("RUNNING");
            String state = phase + " — " + (now - started) / 1000 + "s elapsed";
            callbacks.progress(state, report, raw);
        }
        String report(String outcome) {
            return "GLM performance lab — Q8, cold process\n"
                + "ABI=" + android.os.Build.SUPPORTED_ABIS[0] + "; Android API=" + android.os.Build.VERSION.SDK_INT
                + "; logical CPUs=" + Runtime.getRuntime().availableProcessors() + "\n"
                + profile.description() + "\ninput=" + input + "\nresult=" + outcome
                + "\ntotal ms=" + (SystemClock.elapsedRealtime() - started)
                + "\npreflight / image prep ms=" + preflightMs + "\nhash verification ms=" + hashMs
                + "\nnative process ms=" + (nativeStarted < 0 ? -1 : nativeMs >= 0 ? nativeMs : SystemClock.elapsedRealtime() - nativeStarted)
                + "\nminimum available system memory MiB=" + (minMemory == Long.MAX_VALUE ? -1 : minMemory)
                + "\nmaximum Android thermal status=" + maxThermal
                + "\ninitial resource snapshot=" + (firstSnapshot == null ? "not sampled" : firstSnapshot.report(true))
                + "\nresource stop snapshot=" + stopSnapshot + "\n" + nativeProgress.report();
        }
    }

    private File prepareInput(GlmRun run, File cropped) throws IOException {
        File inputFile = image;
        run.input = bitmap.getWidth() + " x " + bitmap.getHeight() + ", whole photo";
        RectF crop = selectedCrop;
        if (crop != null) {
            Bitmap original = detailBitmap != null ? detailBitmap : bitmap;
            int[] r = ImageLimits.crop(original.getWidth(), original.getHeight(), crop.left, crop.top, crop.right, crop.bottom);
            Runtime rt = Runtime.getRuntime();
            if (rt.maxMemory() - (rt.totalMemory() - rt.freeMemory()) < 4L * r[2] * r[3] + 48 * MIB)
                throw new IOException(context.getString(R.string.crop_heap_error));
            Bitmap region = Bitmap.createBitmap(original, r[0], r[1], r[2], r[3]);
            Bitmap resized = region;
            try {
                int[] target = ImageLimits.size(region.getWidth(), region.getHeight(), 2048, 2048L * 2048);
                resized = Bitmap.createScaledBitmap(region, target[0], target[1], true);
                ModelFiles.requireSpace(session, 32 * MIB);
                try (OutputStream stream = new FileOutputStream(cropped)) {
                    if (!resized.compress(Bitmap.CompressFormat.PNG, 100, stream))
                        throw new IOException(context.getString(R.string.crop_encoding_failed));
                }
                run.input = target[0] + " x " + target[1] + ", selected crop";
                inputFile = cropped;
            } finally {
                if (resized != region) resized.recycle();
                if (region != original) region.recycle();
            }
        }
        return inputFile;
    }

    private ProcessBuilder createProcessBuilder(GlmProfile profile, File inputFile, File out, File err)
            throws IOException {
        File exe = new File(context.getApplicationInfo().nativeLibraryDir, profile.workerName());
        if (!exe.canExecute()) throw new IOException("Native benchmark executable unavailable");
        List<String> command = new ArrayList<>(java.util.Arrays.asList(exe.getAbsolutePath(),
            "-m", model.getAbsolutePath(), "--mmproj", projector.getAbsolutePath(),
            "--image", inputFile.getAbsolutePath(), "-p", "Text Recognition:"));
        command.addAll(profile.options());
        ProcessBuilder pb = new ProcessBuilder(command);
        pb.environment().put("OCR_LAB_PARENT_PID", Integer.toString(android.os.Process.myPid()));
        pb.environment().put("OCR_LAB_VISION_THREADS", Integer.toString(profile.visionThreads));
        pb.environment().put("OCR_LAB_VULKAN_VISION", profile.vulkan() ? "1" : "0");
        pb.redirectOutput(out); pb.redirectError(err);
        return pb;
    }

    void run(GlmProfile profile) {
        GlmRun run = new GlmRun(profile);
        File out = new File(session, "glm.stdout"), err = new File(session, "glm.stderr");
        File cropped = new File(session, "glm-crop.png");
        String raw = "", outcome = "Native worker did not complete";
        boolean complete = false;
        Process process = null;
        try {
            run.guard(true);
            run.tick("");
            long hashStart = SystemClock.elapsedRealtime();
            if (!ModelFiles.GLM_MODEL_HASH.equals(ModelFiles.hash(model, () -> { run.tick(""); return callbacks.cancelled(); }, ModelFiles.GLM_MODEL_MAX)) ||
                !ModelFiles.GLM_VISION_HASH.equals(ModelFiles.hash(projector, () -> { run.tick(""); return callbacks.cancelled(); }, ModelFiles.GLM_VISION_MAX)))
                throw new IOException(context.getString(R.string.model_integrity_failed));
            run.hashMs = SystemClock.elapsedRealtime() - hashStart;
            run.guard(true);
            long prepStart = SystemClock.elapsedRealtime();
            run.phase = "Preparing input image";
            run.tick("");
            File inputFile = prepareInput(run, cropped);
            run.preflightMs = SystemClock.elapsedRealtime() - prepStart;
            run.guard(true);
            ModelFiles.requireSpace(session, 4 * MIB);
            ProcessBuilder pb = createProcessBuilder(profile, inputFile, out, err);
            run.phase = "Starting native worker";
            run.nativeStarted = SystemClock.elapsedRealtime();
            process = pb.start();
            callbacks.childChanged(process);
            process.getOutputStream().close();
            while (!process.waitFor(250, TimeUnit.MILLISECONDS)) {
                run.guard(false);
                if (out.length() > GlmNativeOutput.MAX_BYTES || err.length() > GlmNativeOutput.MAX_BYTES)
                    throw new IOException("Native output exceeded safety limit");
                if (profile.timedOut(SystemClock.elapsedRealtime() - run.nativeStarted))
                    throw new IOException("Native inference timeout (" + profile.timeoutSeconds + "s)");
                if (SystemClock.elapsedRealtime() - run.lastUpdate >= 1000) {
                    run.nativeProgress.parse(GlmNativeOutput.read(err));
                    run.phase = run.nativeProgress.stage;
                    run.tick(GlmNativeOutput.read(out));
                }
            }
            if (callbacks.cancelled()) throw new InterruptedIOException(context.getString(R.string.cancelled));
            run.guard(false);
            if (profile.timedOut(SystemClock.elapsedRealtime() - run.nativeStarted))
                throw new IOException("Native inference timeout (" + profile.timeoutSeconds + "s)");
            run.nativeProgress.parse(GlmNativeOutput.read(err));
            raw = GlmNativeOutput.read(out);
            GlmNativeOutput.Completion completion = GlmNativeOutput.classify(
                process.exitValue(), raw, run.nativeProgress, profile);
            complete = completion.complete;
            outcome = completion.reason;
        } catch (IOException e) {
            outcome = callbacks.cancelled() ? callbacks.cancelReason() : e.getMessage();
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
            outcome = "Interrupted";
        } catch (OutOfMemoryError e) {
            outcome = context.getString(R.string.stopped_insufficient_app_memory);
        } catch (Exception e) {
            outcome = context.getString(R.string.failed) + e.getClass().getSimpleName();
        } finally {
            if (process != null && process.isAlive()) {
                process.destroyForcibly();
                try { process.waitFor(5, TimeUnit.SECONDS); }
                catch (InterruptedException e) { Thread.currentThread().interrupt(); }
            }
            if (run.nativeStarted >= 0) run.nativeMs = SystemClock.elapsedRealtime() - run.nativeStarted;
            if (!complete) {
                try { run.nativeProgress.parse(GlmNativeOutput.read(err)); } catch (IOException ignored) {}
                try { raw = GlmNativeOutput.read(out); } catch (IOException ignored) {}
            }
            callbacks.childChanged(null);
            out.delete(); err.delete(); cropped.delete();
            run.sample();
            final boolean ok = complete && !callbacks.cancelled();
            final String result = callbacks.cancelled() ? callbacks.cancelReason() : outcome;
            final String reading = raw;
            final String report = run.report(result);
            callbacks.finished(ok, result, reading, report);
        }
    }
}
