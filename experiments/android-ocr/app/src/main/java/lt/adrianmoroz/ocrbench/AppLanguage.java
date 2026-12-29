package lt.adrianmoroz.ocrbench;

import android.app.Activity;
import android.app.AlertDialog;
import android.content.Context;
import android.content.res.Configuration;
import java.util.Locale;

final class AppLanguage {
    private static final String SETTINGS = "interface";
    private static final String KEY = "language";
    private static final String[] CODES = {"en", "lt", "pl"};
    private static final String[] NAMES = {"English", "Lietuvių", "Polski"};

    private AppLanguage() {}

    static Context apply(Context base) {
        String saved = base.getSharedPreferences(SETTINGS, Context.MODE_PRIVATE).getString(KEY, null);
        for (String code : CODES) {
            if (code.equals(saved)) {
                Configuration config = new Configuration(base.getResources().getConfiguration());
                config.setLocale(Locale.forLanguageTag(code));
                return base.createConfigurationContext(config);
            }
        }
        return base;
    }

    private static int selected(Activity host) {
        String language = host.getResources().getConfiguration().getLocales().get(0).getLanguage();
        for (int i = 0; i < CODES.length; i++) {
            if (CODES[i].equals(language)) return i;
        }
        return 0;
    }

    static String current(Activity host) {
        return NAMES[selected(host)];
    }

    static void choose(Activity host, boolean hasPhoto) {
        int active = selected(host);
        new AlertDialog.Builder(host)
            .setTitle(R.string.language)
            .setSingleChoiceItems(NAMES, active, (dialog, index) -> {
                dialog.dismiss();
                if (active == index) return;
                if (!hasPhoto) {
                    change(host, index);
                    return;
                }
                new AlertDialog.Builder(host)
                    .setMessage(R.string.language_reload_warning)
                    .setNegativeButton(android.R.string.cancel, null)
                    .setPositiveButton(R.string.change_language, (d, which) -> change(host, index))
                    .show();
            })
            .setNegativeButton(android.R.string.cancel, null)
            .show();
    }

    private static void change(Activity host, int index) {
        host.getSharedPreferences(SETTINGS, Context.MODE_PRIVATE).edit().putString(KEY, CODES[index]).apply();
        host.recreate();
    }
}
