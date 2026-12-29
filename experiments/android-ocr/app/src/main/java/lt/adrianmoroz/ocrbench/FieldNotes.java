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
    private final MainActivity host;
    private final ScrollView scroll;
    private final LinearLayout lab;
    private final SharedPreferences storage;
    private final Watchlist list;
    private final Runnable barcode;
    private Runnable back;

    FieldNotes(MainActivity host, ScrollView scroll, LinearLayout lab, Runnable barcode) {
        this.host = host;
        this.scroll = scroll;
        this.lab = lab;
        lab.setTag("inspector-lab");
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
        host.setInAppBack(previous != null);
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
            action(root, host.getString(R.string.back), PAPER, previous);
            text(root, title, 34);
        }
        root.setAccessibilityPaneTitle(title);
        return root;
    }

    void home() {
        LinearLayout root = screen("Ingredient Inspector", null);
        root.setTag("inspector-home");
        LinearLayout hero = new LinearLayout(host);
        hero.setOrientation(LinearLayout.VERTICAL);
        page(hero);
        hero.setBackgroundColor(TINT);
        int inset = -dp(root, 24);
        LinearLayout.LayoutParams params = new LinearLayout.LayoutParams(-1, -2);
        params.setMargins(inset, inset, inset, dp(root, 14));
        root.addView(hero, params);
        text(hero, "Ingredient Inspector", 20);
        action(hero, host.getString(R.string.language) + " · " + AppLanguage.current(host),
            PAPER, () -> AppLanguage.choose(host, host.hasPhoto()));
        ImageView art = new ImageView(host);
        art.setImageResource(R.drawable.field_kit);
        art.setAdjustViewBounds(true);
        art.setMaxHeight(dp(art, 190));
        art.setImportantForAccessibility(View.IMPORTANT_FOR_ACCESSIBILITY_NO);
        hero.addView(art, -1, -2);
        text(root, host.getString(R.string.check_a_label), 36);
        text(root, host.getString(R.string.home_intro), 17);
        action(root, host.getString(R.string.choose_an_ingredient_photo), INK, this::openLab);
        action(root, host.getString(R.string.paste_or_type_text), PAPER, () -> editor("", this::home));
        action(root, host.getString(R.string.scan_a_barcode), PAPER, barcode);
        action(root, host.getString(R.string.edit_watchlist, list.terms().size()), TINT, () -> watchlist(this::home));
        text(root, host.getString(R.string.verify_package), 15);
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
        LinearLayout root = screen(host.getString(R.string.watchlist_title), previous);
        text(root, host.getString(R.string.watchlist_privacy), 17);
        EditText entry = input(root, host.getString(R.string.ingredient_name));
        entry.setSingleLine();
        action(root, host.getString(R.string.add_ingredient), INK, () -> {
            try {
                list.add(entry.getText().toString());
            } catch (Watchlist.Rejected error) {
                entry.setError(host.getString(switch (error.problem) {
                    case INVALID -> R.string.invalid_name;
                    case FULL -> R.string.the_list_holds_50_ingredients;
                    case DUPLICATE -> R.string.already_on_your_list;
                }));
                return;
            }
            save(previous);
        });
        for (String name : list.terms()) action(root, host.getString(R.string.remove, name), PAPER, () -> {
            list.remove(name);
            save(previous);
        });
    }

    private void save(Runnable previous) {
        storage.edit().putStringSet("terms", new HashSet<>(list.terms())).apply();
        watchlist(previous);
    }

    void editor(String source, Runnable previous) {
        LinearLayout root = screen(host.getString(R.string.review_the_text), previous);
        text(root, host.getString(R.string.review_instructions), 17);
        EditText entry = input(root, host.getString(R.string.ingredients));
        entry.setMinLines(5);
        entry.setGravity(Gravity.TOP | Gravity.START);
        entry.setText(source);
        action(root, host.getString(R.string.watchlist_count, list.terms().size()), TINT, () -> {
            String value = entry.getText().toString();
            watchlist(() -> editor(value, previous));
        });
        action(root, host.getString(R.string.check_ingredients), INK, () -> {
            String value = entry.getText().toString();
            if (value.trim().isEmpty()) entry.setError(host.getString(R.string.enter_the_ingredients_first));
            else if (value.length() > IngredientCheck.LIMIT) entry.setError(host.getString(R.string.label_limit));
            else if (list.terms().isEmpty()) entry.setError(host.getString(R.string.empty_watchlist));
            else {
                results(new IngredientCheck(value, list.terms()), () -> editor(value, previous));
            }
        });
    }

    private void results(IngredientCheck check, Runnable previous) {
        int count = check.found.size();
        LinearLayout root = screen(count == 0
            ? host.getString(check.possible.isEmpty() ? R.string.no_matches : R.string.no_exact_matches)
            : count == 1 ? host.getString(R.string.single_match) : host.getString(R.string.match_count, count), previous);
        TextView summary = text(root, count == 0 ? host.getString(R.string.in_the_text_you_entered) : String.join(", ", check.found), 20);
        summary.setBackgroundColor(count == 0 ? TINT : YELLOW);
        int pad = dp(root, 16);
        summary.setPadding(pad, pad, pad, pad);
        if (!check.possible.isEmpty()) {
            LinearLayout suggestions = new LinearLayout(host);
            suggestions.setOrientation(LinearLayout.VERTICAL);
            suggestions.setBackgroundColor(0xfffff0d5);
            suggestions.setPadding(pad, pad, pad, pad);
            root.addView(suggestions);
            text(suggestions, host.getString(R.string.possible_matches), 20);
            for (IngredientCheck.Possible match : check.possible) {
                text(suggestions, host.getString(R.string.possible_evidence, match.term(),
                    check.text.substring(match.start(), match.end())), 18).setTextIsSelectable(true);
            }
            text(suggestions, host.getString(R.string.possible_warning), 17);
        }
        SpannableString evidence = new SpannableString(check.text);
        for (int[] range : check.spans) {
            evidence.setSpan(new BackgroundColorSpan(YELLOW), range[0], range[1], Spanned.SPAN_EXCLUSIVE_EXCLUSIVE);
            evidence.setSpan(new UnderlineSpan(), range[0], range[1], Spanned.SPAN_EXCLUSIVE_EXCLUSIVE);
        }
        text(root, evidence, 18).setTextIsSelectable(true);
        text(root, host.getString(R.string.result_warning), 17);
        action(root, host.getString(R.string.check_another_label), INK, this::home);
        action(root, host.getString(R.string.edit_text), PAPER, previous);
    }
}
