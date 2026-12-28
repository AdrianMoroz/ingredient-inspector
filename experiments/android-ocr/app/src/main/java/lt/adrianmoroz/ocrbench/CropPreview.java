package lt.adrianmoroz.ocrbench;

import android.content.Context;
import android.graphics.*;
import android.view.MotionEvent;
import android.view.View;

/** Normalized rectangle in the displayed (EXIF-oriented) image, not the view. */
final class CropPreview extends View {
    private final Paint paint = new Paint(Paint.ANTI_ALIAS_FLAG | Paint.FILTER_BITMAP_FLAG);
    private final RectF bounds = new RectF();
    private Bitmap photo;
    private RectF selection;
    private float startX, startY;
    private boolean dragging;
    private final Runnable changed;

    CropPreview(Context context, Runnable changed) {
        super(context);
        this.changed = changed;
        setContentDescription("Ingredient photo. Drag a rectangle around the entire ingredient list, or use whole photo.");
    }

    void setPhoto(Bitmap bitmap) {
        photo = bitmap;
        selection = null;
        invalidate();
    }

    void resetCrop() {
        selection = null;
        invalidate();
        changed.run();
    }

    RectF crop() { return selection == null ? null : new RectF(selection); }

    @Override protected void onDraw(Canvas canvas) {
        super.onDraw(canvas);
        bounds.setEmpty();
        if (photo == null) return;
        float scale = Math.min((float) getWidth() / photo.getWidth(), (float) getHeight() / photo.getHeight());
        float w = photo.getWidth() * scale, h = photo.getHeight() * scale;
        bounds.set((getWidth() - w) / 2, (getHeight() - h) / 2, (getWidth() + w) / 2, (getHeight() + h) / 2);
        paint.setStyle(Paint.Style.FILL);
        canvas.drawBitmap(photo, null, bounds, paint);
        if (selection != null) {
            RectF r = new RectF(bounds.left + selection.left * w, bounds.top + selection.top * h,
                bounds.left + selection.right * w, bounds.top + selection.bottom * h);
            paint.setColor(0x88000000);
            canvas.drawRect(bounds.left, bounds.top, bounds.right, r.top, paint);
            canvas.drawRect(bounds.left, r.bottom, bounds.right, bounds.bottom, paint);
            canvas.drawRect(bounds.left, r.top, r.left, r.bottom, paint);
            canvas.drawRect(r.right, r.top, bounds.right, r.bottom, paint);
            paint.setColor(0xffffd740);
            paint.setStyle(Paint.Style.STROKE);
            paint.setStrokeWidth(3 * getResources().getDisplayMetrics().density);
            canvas.drawRect(r, paint);
        }
    }

    private static float unit(float n) { return Math.max(0, Math.min(1, n)); }

    @Override public boolean onTouchEvent(MotionEvent event) {
        if (!isEnabled() || photo == null || bounds.isEmpty()) return false;
        float x = unit((event.getX() - bounds.left) / bounds.width());
        float y = unit((event.getY() - bounds.top) / bounds.height());
        switch (event.getActionMasked()) {
            case MotionEvent.ACTION_DOWN:
                if (!bounds.contains(event.getX(), event.getY())) return false;
                getParent().requestDisallowInterceptTouchEvent(true);
                startX = x; startY = y; dragging = true;
                return true;
            case MotionEvent.ACTION_MOVE:
            case MotionEvent.ACTION_UP:
                if (!dragging) return false;
                selection = new RectF(Math.min(startX, x), Math.min(startY, y),
                    Math.max(startX, x), Math.max(startY, y));
                if (event.getActionMasked() == MotionEvent.ACTION_UP) {
                    dragging = false;
                    getParent().requestDisallowInterceptTouchEvent(false);
                    if (selection.width() < .02f || selection.height() < .02f) selection = null;
                    performClick();
                    changed.run();
                }
                invalidate();
                return true;
            case MotionEvent.ACTION_CANCEL:
                dragging = false;
                resetCrop();
                getParent().requestDisallowInterceptTouchEvent(false);
                return true;
            default: return true;
        }
    }

    @Override public boolean performClick() { super.performClick(); return true; }
}
