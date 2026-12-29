package lt.adrianmoroz.ocrbench;

import java.util.Collection;
import java.util.Collections;
import java.util.Set;
import java.util.TreeSet;
import java.util.regex.Pattern;

/** Local ingredient names. Persistence belongs to the Android caller. */
final class Watchlist {
    private static final int MAX_TERMS = 50;
    private static final int MAX_NAME_LENGTH = 100;
    private static final Pattern NAME = Pattern.compile("[\\p{L}\\p{N}]");
    private static final Pattern CONTROL = Pattern.compile("[\\p{Cc}\\p{Cf}]");
    private final Set<String> names = new TreeSet<>(String.CASE_INSENSITIVE_ORDER);

    Watchlist(Collection<String> saved) {
        names.addAll(saved);
    }

    Set<String> terms() {
        return Collections.unmodifiableSet(names);
    }

    enum Problem { INVALID, FULL, DUPLICATE }

    static final class Rejected extends IllegalArgumentException {
        final Problem problem;

        Rejected(Problem problem) {
            super(problem.name());
            this.problem = problem;
        }
    }

    void add(String input) {
        String name = IngredientCheck.normalize(input);
        if (name.length() > MAX_NAME_LENGTH || !NAME.matcher(name).find() || CONTROL.matcher(name).find())
            throw new Rejected(Problem.INVALID);
        if (names.size() >= MAX_TERMS)
            throw new Rejected(Problem.FULL);
        if (!names.add(name))
            throw new Rejected(Problem.DUPLICATE);
    }

    void remove(String name) {
        names.remove(name);
    }
}
