package lt.adrianmoroz.ocrbench;

import android.Manifest;
import android.app.Activity;
import android.content.ClipData;
import android.content.ClipboardManager;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.graphics.Bitmap;
import android.graphics.ImageDecoder;
import android.graphics.ImageFormat;
import android.hardware.Camera;
import android.net.Uri;
import android.os.*;
import android.text.*;
import android.text.InputFilter;
import android.view.*;
import android.widget.*;
import java.util.*;

/** A foreground-only, local barcode experiment. Camera access is optional and user initiated. */
@SuppressWarnings("deprecation") // Legacy preview API is intentionally isolated here; API 29+ lab.
public final class BarcodeActivity extends Activity {
    private static final int CAMERA_PERMISSION = 41, PHOTO = 42;
    private static final String WEBSITE = "https://ingredient-inspector.adrianmoroz1999.workers.dev/";
    private HandlerThread thread;
    private Handler worker;
    private SurfaceView surface;
    private Button start, stop, torch, photo, open, copy, expand;
    private EditText code;
    private TextView status, validity;
    private LinearLayout candidates;
    private volatile Session current;
    private volatile int imageGeneration;
    private boolean reading, resumed, destroyed;
    private boolean surfaceReady;

    private static final class Session {
        volatile boolean active = true;
        boolean opening;
        Camera camera; // Camera and callbacks belong to the worker looper.
        boolean torch;
        long lastFrame;
    }

    @Override protected void attachBaseContext(android.content.Context base) {
        super.attachBaseContext(AppLanguage.apply(base));
    }

    @Override public void onCreate(Bundle saved) {
        super.onCreate(saved);
        thread = new HandlerThread("local-barcode");
        thread.start();
        worker = new Handler(thread.getLooper());
        ScrollView scroll = new ScrollView(this);
        LinearLayout layout = new LinearLayout(this);
        layout.setOrientation(LinearLayout.VERTICAL);
        InspectorStyle.page(layout);
        scroll.setBackgroundColor(InspectorStyle.PAPER);
        scroll.addView(layout);
        scroll.setOnApplyWindowInsetsListener((v, insets) -> {
            scroll.setPadding(insets.getSystemWindowInsetLeft(), insets.getSystemWindowInsetTop(),
                insets.getSystemWindowInsetRight(), insets.getSystemWindowInsetBottom());
            return insets;
        });
        setContentView(scroll);
        TextView heading = new TextView(this);
        heading.setText(getString(R.string.retail_barcode));
        heading.setTextSize(34);
        heading.setTextColor(InspectorStyle.INK);
        heading.setTypeface(android.graphics.Typeface.DEFAULT_BOLD);
        heading.setAccessibilityHeading(true);
        layout.addView(heading);
        TextView info = new TextView(this);
        info.setText(getString(R.string.barcode_warning));
        layout.addView(info);
        status = new TextView(this);
        status.setText(getString(R.string.barcode_instructions));
        status.setAccessibilityLiveRegion(View.ACCESSIBILITY_LIVE_REGION_POLITE);
        layout.addView(status);
        start = button(layout, getString(R.string.start_barcode_camera), this::requestCamera);
        InspectorStyle.style(start, InspectorStyle.INK);
        surface = new SurfaceView(this);
        surface.setContentDescription(getString(R.string.live_barcode_camera_preview));
        surface.setVisibility(View.GONE);
        layout.addView(surface, new LinearLayout.LayoutParams(
            LinearLayout.LayoutParams.MATCH_PARENT, (int) (320 * getResources().getDisplayMetrics().density)));
        surface.getHolder().addCallback(new SurfaceHolder.Callback() {
            @Override public void surfaceCreated(SurfaceHolder holder) {
                surfaceReady = true;
                openWhenReady();
            }
            @Override public void surfaceChanged(SurfaceHolder holder, int format, int w, int h) {}
            @Override public void surfaceDestroyed(SurfaceHolder holder) {
                surfaceReady = false;
                if (current != null) stopCamera(getString(R.string.camera_stopped));
            }
        });
        stop = button(layout, getString(R.string.stop_camera), () -> stopCamera(getString(R.string.camera_stopped)));
        torch = button(layout, getString(R.string.toggle_flashlight), this::toggleTorch);
        photo = button(layout, getString(R.string.scan_barcode_from_photo), this::pickPhoto);
        candidates = new LinearLayout(this);
        candidates.setOrientation(LinearLayout.VERTICAL);
        layout.addView(candidates);
        TextView label = new TextView(this);
        label.setText(getString(R.string.retail_barcode_gtin));
        layout.addView(label);
        code = new EditText(this);
        code.setId(View.generateViewId());
        label.setLabelFor(code.getId());
        code.setInputType(android.text.InputType.TYPE_CLASS_NUMBER);
        code.setFilters(new InputFilter[]{new InputFilter.LengthFilter(14)});
        code.setSingleLine(true);
        layout.addView(code);
        validity = new TextView(this);
        layout.addView(validity);
        code.addTextChangedListener(new TextWatcher() {
            public void beforeTextChanged(CharSequence s, int start, int count, int after) {}
            public void onTextChanged(CharSequence s, int start, int before, int count) {
                refresh();
            }
            public void afterTextChanged(Editable s) {}
        });
        button(layout, getString(R.string.clear_barcode), () -> {
            stopCamera(getString(R.string.barcode_cleared));
            imageGeneration++;
            reading = false;
            candidates.removeAllViews();
            code.setText("");
            refresh();
        });
        expand = button(layout, getString(R.string.expand_upce), () -> {
            String expanded = RetailDecoder.retail(code.getText().toString(), com.google.zxing.BarcodeFormat.UPC_E);
            if (expanded == null) status.setText(getString(R.string.invalid_upce));
            else {
                code.setText(expanded);
                status.setText(getString(R.string.expanded_upce));
            }
        });
        copy = button(layout, getString(R.string.copy_valid_barcode), () -> {
            String value = code.getText().toString();
            if (!RetailDecoder.validGtin(value)) return;
            getSystemService(ClipboardManager.class).setPrimaryClip(ClipData.newPlainText(getString(R.string.retail_barcode), value));
            status.setText(getString(R.string.barcode_copied));
        });
        open = button(layout, getString(R.string.open_website), () -> {
            String value = code.getText().toString();
            if (!RetailDecoder.validGtin(value)) return;
            // Deliberate external browser navigation only. No app networking, no photo or watchlist.
            try {
                Intent intent = new Intent(Intent.ACTION_VIEW, Uri.parse(WEBSITE + "#barcode=" + value));
                intent.addCategory(Intent.CATEGORY_BROWSABLE);
                startActivity(intent);
            } catch (android.content.ActivityNotFoundException e) {
                status.setText(getString(R.string.browser_unavailable));
            }
        });
        TextView handoffInfo = new TextView(this);
        handoffInfo.setText(getString(R.string.handoff_notice));
        layout.addView(handoffInfo);
        button(layout, getString(R.string.back_to_home), this::finish);
        refresh();
    }

    private Button button(LinearLayout parent, String text, Runnable action) {
        Button b = new Button(this);
        InspectorStyle.style(b, InspectorStyle.PAPER);
        b.setText(text); b.setOnClickListener(v -> action.run()); parent.addView(b); return b;
    }

    private void refresh() {
        if (open == null || copy == null) return;
        boolean live = current != null;
        start.setEnabled(!live && !reading);
        stop.setEnabled(live);
        photo.setEnabled(!live && !reading);
        code.setEnabled(!live && !reading);
        if (!live) torch.setEnabled(false);
        String value = code.getText().toString();
        boolean valid = !live && !reading && RetailDecoder.validGtin(value);
        validity.setText(value.isEmpty() ? "" : valid ? getString(R.string.valid_gtin_check_digit) : getString(R.string.invalid_check_digit));
        expand.setEnabled(!live && !reading && value.matches("[0-9]{8}"));
        copy.setEnabled(valid);
        open.setEnabled(valid);
    }

    private void requestCamera() {
        if (reading || current != null || !resumed) return;
        if (checkSelfPermission(Manifest.permission.CAMERA) != PackageManager.PERMISSION_GRANTED) {
            requestPermissions(new String[]{Manifest.permission.CAMERA}, CAMERA_PERMISSION);
            return;
        }
        code.setText(""); candidates.removeAllViews();
        current = new Session();
        surface.setVisibility(View.VISIBLE);
        status.setText(getString(R.string.opening_rear_camera));
        refresh();
        openWhenReady();
    }

    @Override public void onRequestPermissionsResult(int requestCode, String[] permissions, int[] results) {
        super.onRequestPermissionsResult(requestCode, permissions, results);
        if (requestCode == CAMERA_PERMISSION) status.setText(results.length > 0 && results[0] == PackageManager.PERMISSION_GRANTED
            ? getString(R.string.camera_granted) : getString(R.string.camera_denied));
    }

    private void openWhenReady() {
        Session s = current;
        if (s == null || !surfaceReady || s.opening || !surface.getHolder().getSurface().isValid()) return;
        s.opening = true;
        SurfaceHolder holder = surface.getHolder();
        int rotation = getWindowManager().getDefaultDisplay().getRotation();
        worker.post(() -> {
            try {
                if (!s.active) return;
                if (checkSelfPermission(Manifest.permission.CAMERA) != PackageManager.PERMISSION_GRANTED)
                    throw new SecurityException("Camera permission unavailable");
                checkResources();
                int id = -1;
                Camera.CameraInfo info = new Camera.CameraInfo();
                for (int i = 0; i < Camera.getNumberOfCameras(); i++) {
                    Camera.getCameraInfo(i, info);
                    if (info.facing == Camera.CameraInfo.CAMERA_FACING_BACK) { id = i; break; }
                }
                if (id < 0) throw new IllegalStateException("Rear camera unavailable");
                s.camera = Camera.open(id);
                if (!s.active) { release(s); return; }
                Camera.Parameters parameters = s.camera.getParameters();
                Camera.Size selected = null;
                for (Camera.Size size : parameters.getSupportedPreviewSizes()) {
                    long pixels = (long) size.width * size.height;
                    if (Math.max(size.width, size.height) <= 1920 && pixels <= 2_073_600L
                        && (selected == null || pixels > (long) selected.width * selected.height)) selected = size;
                }
                if (selected == null) throw new IllegalStateException("No bounded camera preview size");
                if (!parameters.getSupportedPreviewFormats().contains(ImageFormat.NV21))
                    throw new IllegalStateException("Camera preview format unavailable");
                parameters.setPreviewSize(selected.width, selected.height);
                parameters.setPreviewFormat(ImageFormat.NV21);
                List<String> modes = parameters.getSupportedFocusModes();
                if (modes != null && modes.contains(Camera.Parameters.FOCUS_MODE_CONTINUOUS_PICTURE))
                    parameters.setFocusMode(Camera.Parameters.FOCUS_MODE_CONTINUOUS_PICTURE);
                s.camera.setParameters(parameters);
                Camera.Size actual = s.camera.getParameters().getPreviewSize();
                int w = actual.width, h = actual.height;
                if (w <= 0 || h <= 0 || (long) w * h > 2_073_600L) throw new IllegalStateException("Unexpected camera dimensions");
                int degrees = rotation == Surface.ROTATION_90 ? 90 : rotation == Surface.ROTATION_180 ? 180 :
                    rotation == Surface.ROTATION_270 ? 270 : 0;
                s.camera.setDisplayOrientation((info.orientation - degrees + 360) % 360);
                s.camera.setPreviewDisplay(holder);
                List<String> flashes = parameters.getSupportedFlashModes();
                boolean canTorch = flashes != null && flashes.contains(Camera.Parameters.FLASH_MODE_TORCH)
                    && flashes.contains(Camera.Parameters.FLASH_MODE_OFF);
                s.camera.setErrorCallback((error, camera) -> failure(s, getString(R.string.camera_error_try_a_photo)));
                s.camera.setPreviewCallbackWithBuffer((frame, camera) -> {
                    if (!s.active || frame == null) return;
                    try {
                        long now = SystemClock.elapsedRealtime();
                        if (now - s.lastFrame < 180) return;
                        s.lastFrame = now;
                        checkResources();
                        List<String> found = RetailDecoder.decode(frame, w, h, false);
                        if (!found.isEmpty()) {
                            s.active = false;
                            release(s);
                            runOnUiThread(() -> {
                                if (current != s || destroyed) return;
                                stopCamera(getString(R.string.barcode_detected));
                                showMatches(found);
                            });
                        }
                    } catch (RuntimeException | OutOfMemoryError error) {
                        failure(s, getString(R.string.barcode_stopped));
                    } finally {
                        if (s.active && s.camera == camera) {
                            try { camera.addCallbackBuffer(frame); } catch (RuntimeException ignored) {}
                        }
                    }
                });
                s.camera.addCallbackBuffer(new byte[w * h * 3 / 2]);
                s.camera.startPreview();
                runOnUiThread(() -> {
                    if (current == s && s.active && !destroyed) {
                        torch.setEnabled(canTorch);
                        status.setText(getString(R.string.barcode_aim));
                    }
                });
            } catch (Exception | OutOfMemoryError e) {
                failure(s, getString(R.string.camera_unavailable));
            }
        });
    }

    private void failure(Session s, String message) {
        s.active = false;
        release(s);
        runOnUiThread(() -> {
            if (current == s && !destroyed) stopCamera(message);
        });
    }
    private static void release(Session s) {
        Camera camera = s.camera;
        s.camera = null;
        if (camera != null) {
            try { camera.setPreviewCallbackWithBuffer(null); } catch (RuntimeException ignored) {}
            try { camera.stopPreview(); } catch (RuntimeException ignored) {}
            try { camera.release(); } catch (RuntimeException ignored) {}
        }
    }
    private void stopCamera(String message) {
        Session s = current;
        current = null;
        if (s != null) {
            s.active = false;
            worker.post(() -> release(s));
        }
        surface.setVisibility(View.GONE);
        torch.setText(getString(R.string.toggle_flashlight));
        status.setText(message);
        refresh();
    }
    private void toggleTorch() {
        Session s = current;
        if (s == null) return;
        worker.post(() -> {
            if (!s.active || s.camera == null) return;
            try {
                Camera.Parameters p = s.camera.getParameters();
                p.setFlashMode(s.torch ? Camera.Parameters.FLASH_MODE_OFF : Camera.Parameters.FLASH_MODE_TORCH);
                s.camera.setParameters(p);
                s.torch = !s.torch;
                boolean on = s.torch;
                runOnUiThread(() -> { if (current == s) torch.setText(on ? getString(R.string.turn_flashlight_off) : getString(R.string.turn_flashlight_on)); });
            } catch (RuntimeException e) {
                runOnUiThread(() -> { if (current == s) status.setText(getString(R.string.flashlight_unavailable)); });
            }
        });
    }

    private void checkResources() {
        android.app.ActivityManager.MemoryInfo info = new android.app.ActivityManager.MemoryInfo();
        getSystemService(android.app.ActivityManager.class).getMemoryInfo(info);
        if (info.lowMemory || info.availMem < 256L * 1024 * 1024)
            throw new IllegalStateException("Insufficient system memory");
        if (getSystemService(PowerManager.class).getCurrentThermalStatus() >= PowerManager.THERMAL_STATUS_MODERATE)
            throw new IllegalStateException("Allow device to cool");
    }

    private void pickPhoto() {
        if (reading || current != null) return;
        Intent intent = new Intent(Intent.ACTION_OPEN_DOCUMENT);
        intent.setType("image/*");
        intent.addCategory(Intent.CATEGORY_OPENABLE);
        intent.putExtra(Intent.EXTRA_LOCAL_ONLY, true);
        try { startActivityForResult(intent, PHOTO); }
        catch (android.content.ActivityNotFoundException e) { status.setText(getString(R.string.photo_picker_unavailable)); }
    }

    @Override protected void onActivityResult(int request, int result, Intent data) {
        super.onActivityResult(request, result, data);
        if (request != PHOTO || result != RESULT_OK || data == null || data.getData() == null || destroyed) return;
        Uri uri = data.getData();
        if (!"content".equals(uri.getScheme())) { status.setText(getString(R.string.unsupported_file_source)); return; }
        final int generation = ++imageGeneration;
        reading = true;
        code.setText(""); candidates.removeAllViews();
        status.setText(getString(R.string.reading_photo_locally));
        refresh();
        worker.post(() -> {
            Bitmap bitmap = null;
            List<String> found = Collections.emptyList();
            String failure = null;
            try {
                checkResources();
                bitmap = ImageDecoder.decodeBitmap(ImageDecoder.createSource(getContentResolver(), uri), (decoder, info, source) -> {
                    int w = info.getSize().getWidth(), h = info.getSize().getHeight();
                    if (w <= 0 || h <= 0 || w > 16000 || h > 16000 || (long) w * h > 100_000_000L)
                        throw new IllegalArgumentException("Invalid photo dimensions");
                    double scale = Math.min(1, Math.min(3600.0 / Math.max(w, h), Math.sqrt(6_000_000.0 / ((long) w * h))));
                    decoder.setTargetSize(Math.max(1, (int)(w * scale)), Math.max(1, (int)(h * scale)));
                    decoder.setAllocator(ImageDecoder.ALLOCATOR_SOFTWARE);
                    decoder.setTargetColorSpace(android.graphics.ColorSpace.get(android.graphics.ColorSpace.Named.SRGB));
                });
                int w = bitmap.getWidth(), h = bitmap.getHeight();
                byte[] luma = new byte[w * h];
                int[] row = new int[w];
                for (int y = 0; y < h; y++) {
                    if (generation != imageGeneration) return;
                    bitmap.getPixels(row, 0, w, 0, y, w, 1);
                    for (int x = 0; x < w; x++) {
                        int p = row[x];
                        luma[y*w+x] = (byte)((77 * ((p >>> 16) & 255) + 150 * ((p >>> 8) & 255) + 29 * (p & 255)) >>> 8);
                    }
                }
                checkResources();
                if (generation == imageGeneration) found = RetailDecoder.decode(luma, w, h, true);
            } catch (Exception | OutOfMemoryError e) {
                failure = getString(R.string.photo_failed);
            } finally { if (bitmap != null) bitmap.recycle(); }
            List<String> results = found;
            String message = failure;
            runOnUiThread(() -> {
                if (destroyed || generation != imageGeneration) return;
                reading = false;
                if (message != null) status.setText(message);
                else showMatches(results);
                refresh();
            });
        });
    }
    private void showMatches(List<String> found) {
        candidates.removeAllViews();
        code.setText("");
        if (found.isEmpty()) status.setText(getString(R.string.barcode_missing));
        else if (found.size() == 1) {
            code.setText(found.get(0));
            status.setText(getString(R.string.valid_barcode_detected));
        } else {
            status.setText(getString(R.string.barcode_multiple));
            for (String value : found) button(candidates, value, () -> {
                code.setText(value);
                candidates.removeAllViews();
                status.setText(getString(R.string.barcode_selected));
            });
        }
        refresh();
    }
    @Override protected void onResume() { super.onResume(); resumed = true; }
    @Override protected void onPause() {
        resumed = false;
        if (current != null) stopCamera(getString(R.string.scanner_closed));
        if (reading) {
            imageGeneration++;
            reading = false;
            status.setText(getString(R.string.photo_scan_cancelled));
            refresh();
        }
        super.onPause();
    }
    @Override protected void onDestroy() {
        destroyed = true;
        imageGeneration++;
        if (current != null) stopCamera(getString(R.string.camera_stopped));
        thread.quitSafely();
        super.onDestroy();
    }
}
