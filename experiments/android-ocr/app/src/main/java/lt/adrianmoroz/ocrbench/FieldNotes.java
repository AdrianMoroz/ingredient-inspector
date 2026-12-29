package lt.adrianmoroz.ocrbench;

import static lt.adrianmoroz.ocrbench.InspectorStyle.*;

import android.app.Activity;
import android.content.SharedPreferences;
import android.graphics.Typeface;
import android.text.*;
import android.text.style.*;
import android.view.*;
import android.widget.*;
import java.util.*;

final class FieldNotes {
    private final Activity host;
    private final ScrollView scroll;
    private final LinearLayout lab;
    private final SharedPreferences storage;
    private final Watchlist list;
    private final Runnable barcode;
    private Runnable back;

    FieldNotes(Activity host, ScrollView scroll, LinearLayout lab, Runnable barcode) {
        this.host = host;
        this.scroll = scroll;
        this.lab = lab;
        this.barcode = barcode;
        storage = host.getSharedPreferences("watchlist", Activity.MODE_PRIVATE);
        list = new Watchlist(storage.getStringSet("terms", Collections.emptySet()));
        home();
    }

    private Button action(LinearLayout parent, String name, int color, Runnable task) {
        Button b = new Button(host);
        b.setText(name);
        style(b, color);
        b.setOnClickListener(v -> task.run());
        parent.addView(b);
        return b;
    }

    private TextView text(LinearLayout parent, CharSequence content, int size) {
        TextView v = new TextView(host);
        v.setText(content);
        v.setTextColor(INK);
        v.setTextSize(size);
        int pad = dp(v, 10);
        v.setPadding(0, pad, 0, pad);
        if (size >= 20) {
            v.setTypeface(Typeface.DEFAULT_BOLD);
            v.setAccessibilityHeading(true);
            v.setLetterSpacing(-0.035f);
        }
        parent.addView(v);
        return v;
    }

    private void show(LinearLayout layout, Runnable previous) {
        back = previous;
        scroll.removeAllViews();
        scroll.addView(layout);
        scroll.scrollTo(0, 0);
    }

    boolean back() {
        if (back == null) return false;
        back.run();
        return true;
    }

    private LinearLayout screen(String title, Runnable previous) {
        LinearLayout root = new LinearLayout(host);
        root.setOrientation(LinearLayout.VERTICAL);
        page(root);
        show(root, previous);
        if (previous != null) {
            action(root, "← Back", PAPER, previous);
            text(root, title, 34);
        }
        root.setAccessibilityPaneTitle(title);
        return root;
    }

    void home() {
        LinearLayout root = screen("Ingredient Inspector", null);
        LinearLayout hero = new LinearLayout(host);
        hero.setOrientation(LinearLayout.VERTICAL);
        page(hero);
        hero.setBackgroundColor(TINT);
        int inset = -dp(root, 24);
        LinearLayout.LayoutParams params = new LinearLayout.LayoutParams(-1, -2);
        params.setMargins(inset, inset, inset, dp(root, 14));
        root.addView(hero, params);
        text(hero, "Ingredient Inspector", 20);
        ImageView art = new ImageView(host);
        art.setImageResource(R.drawable.field_kit);
        art.setAdjustViewBounds(true);
        art.setMaxHeight(dp(art, 190));
        art.setImportantForAccessibility(View.IMPORTANT_FOR_ACCESSIBILITY_NO);
        hero.addView(art, -1, -2);
        text(root, "Check a label", 36);
        text(root, "Look for ingredients on your watchlist in food and cosmetics.", 17);
        action(root, "Choose an ingredient photo", INK, this::openLab);
        action(root, "Paste or type text", PAPER, () -> editor("", this::home));
        action(root, "Scan a barcode", PAPER, barcode);
        action(root, "My watchlist (" + list.terms().size() + ")   ·   Edit →", TINT, () -> watchlist(this::home));
        text(root, "Local label checks. Always verify the package.", 15);
    }

    void openLab() { show(lab, this::home); }

    private EditText input(LinearLayout parent, String name) {
        TextView label = text(parent, name, 17);
        EditText field = new EditText(host);
        field.setId(View.generateViewId());
        label.setLabelFor(field.getId());
        field.setTextColor(INK);
        field.setTextSize(18);
        field.setMinHeight(dp(field, 56));
        field.setSaveEnabled(false);
        field.setImportantForAutofill(View.IMPORTANT_FOR_AUTOFILL_NO);
        field.setImeOptions(android.view.inputmethod.EditorInfo.IME_FLAG_NO_PERSONALIZED_LEARNING);
        parent.addView(field);
        return field;
    }

    private void watchlist(Runnable previous) {
        LinearLayout root = screen("My watchlist", previous);
        text(root, "Saved only in this app. Add other spellings separately.", 17);
        EditText entry = input(root, "Ingredient name");
        entry.setSingleLine();
        action(root, "Add ingredient", INK, () -> {
            try {
                list.add(entry.getText().toString());
            } catch (IllegalArgumentException error) {
                entry.setError(error.getMessage());
                return;
            }
            save(previous);
        });
        for (String name : list.terms()) action(root, "Remove " + name, PAPER, () -> {
            list.remove(name);
            save(previous);
        });
    }

    private void save(Runnable previous) {
        storage.edit().putStringSet("terms", new HashSet<>(list.terms())).apply();
        watchlist(previous);
    }

    void editor(String source, Runnable previous) {
        LinearLayout root = screen("Review the text", previous);
        text(root, "Compare the full list with the package. Correct any missed words.", 17);
        EditText entry = input(root, "Ingredients");
        entry.setMinLines(5);
        entry.setGravity(Gravity.TOP | Gravity.START);
        entry.setText(source);
        action(root, "My watchlist (" + list.terms().size() + ")", TINT, () -> {
            String value = entry.getText().toString();
            watchlist(() -> editor(value, previous));
        });
        action(root, "Check ingredients", INK, () -> {
            String value = entry.getText().toString();
            if (value.trim().isEmpty()) entry.setError("Enter the ingredients first.");
            else if (value.length() > IngredientCheck.LIMIT) entry.setError("Check up to 32,000 characters at once.");
            else if (list.terms().isEmpty()) entry.setError("Add ingredients to My watchlist first.");
            else {
                results(new IngredientCheck(value, list.terms()), () -> editor(value, previous));
            }
        });
    }

    private void results(IngredientCheck check, Runnable previous) {
        int count = check.found.size();
        LinearLayout root = screen(count == 0 ? "No matches" : count == 1 ? "1 match" : count + " matches", previous);
        TextView summary = text(root, count == 0 ? "In the text you entered" : String.join(", ", check.found), 20);
        summary.setBackgroundColor(count == 0 ? TINT : YELLOW);
        int pad = dp(root, 16);
        summary.setPadding(pad, pad, pad, pad);
        SpannableString evidence = new SpannableString(check.text);
        for (int[] range : check.spans) {
            evidence.setSpan(new BackgroundColorSpan(YELLOW), range[0], range[1], Spanned.SPAN_EXCLUSIVE_EXCLUSIVE);
            evidence.setSpan(new UnderlineSpan(), range[0], range[1], Spanned.SPAN_EXCLUSIVE_EXCLUSIVE);
        }
        text(root, evidence, 18).setTextIsSelectable(true);
        text(root, "Check the package. OCR can miss words. No match is not proof of absence.", 17);
        action(root, "Check another label", INK, this::home);
        action(root, "Edit text", PAPER, previous);
    }
}
