package lt.adrianmoroz.ocrbench;

import android.content.res.ColorStateList;
import android.graphics.Typeface;
import android.graphics.drawable.GradientDrawable;
import android.graphics.drawable.RippleDrawable;
import android.graphics.drawable.StateListDrawable;
import android.view.View;
import android.widget.Button;
import android.widget.LinearLayout;

final class InspectorStyle {
    private InspectorStyle() {}

    static final int INK = 0xff191934, PAPER = 0xfffffcf5, TINT = 0xffdcd4ff, YELLOW = 0xffffe683;

    static int dp(View v, int size) {
        return Math.round(v.getResources().getDisplayMetrics().density * size);
    }

    static void page(LinearLayout layout) {
        int pad = dp(layout, 24);
        layout.setPadding(pad, pad, pad, pad);
        layout.setBackgroundColor(PAPER);
    }

    private static GradientDrawable shape(View v, int color, int edge) {
        GradientDrawable g = new GradientDrawable();
        g.setCornerRadius(dp(v, 16));
        g.setColor(color);
        g.setStroke(dp(v, 2), edge);
        return g;
    }

    static void style(Button b, int color) {
        b.setAllCaps(false);
        b.setTextSize(17);
        b.setTypeface(Typeface.DEFAULT_BOLD);
        int pad = dp(b, 12);
        b.setPadding(pad, pad, pad, pad);
        b.setMinHeight(dp(b, 58));
        int[][] states = {{-android.R.attr.state_enabled}, {}};
        b.setTextColor(new ColorStateList(states, new int[]{0xff58576c, color == INK ? PAPER : INK}));
        StateListDrawable bg = new StateListDrawable();
        bg.addState(states[0], shape(b, 0xffedebf5, 0xffb3afc1));
        bg.addState(new int[]{android.R.attr.state_focused}, shape(b, color, 0xff7854ff));
        bg.addState(states[1], shape(b, color, color == TINT ? TINT : INK));
        b.setBackground(new RippleDrawable(ColorStateList.valueOf(0x447854ff), bg, null));
        LinearLayout.LayoutParams params = new LinearLayout.LayoutParams(-1, -2);
        params.topMargin = pad;
        b.setLayoutParams(params);
    }
}
