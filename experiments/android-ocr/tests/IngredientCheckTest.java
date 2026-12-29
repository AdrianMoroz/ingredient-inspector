package lt.adrianmoroz.ocrbench;

import java.util.List;

public final class IngredientCheckTest {
    private static void expectRejected(Watchlist list, String term) {
        try {
            list.add(term);
            throw new AssertionError("Unexpected watchlist entry");
        } catch (IllegalArgumentException expected) {
            // Invalid input must leave the saved terms unchanged.
        }
    }

    private static void possible(String term, String source, String expected, int distance) {
        IngredientCheck result = new IngredientCheck(source, List.of(term));
        if (!result.text.equals(source)) throw new AssertionError("Text was modified");
        if (expected == null) {
            if (!result.possible.isEmpty()) throw new AssertionError(result.possible);
        } else {
            if (!result.found.isEmpty() || !result.spans.isEmpty() || result.possible.size() != 1)
                throw new AssertionError("Possible evidence was not separate");
            IngredientCheck.Possible match = result.possible.get(0);
            if (!match.term().equals(term) || match.distance() != distance ||
                match.start() != source.indexOf(expected) || match.end() != match.start() + expected.length() ||
                !result.text.substring(match.start(), match.end()).equals(expected))
                throw new AssertionError(match);
        }
    }

    public static void main(String[] args) {
        Watchlist list = new Watchlist(List.of("Milk"));
        list.add("  Shea\n Butter ");
        expectRejected(list, "shea butter");
        expectRejected(list, "a".repeat(101));
        expectRejected(list, "Milk\u200b");
        expectRejected(list, "...");
        if (list.terms().size() != 2 || !list.terms().contains("Shea Butter"))
            throw new AssertionError("Watchlist normalization");
        list.remove("milk");
        for (int i = 1; i < 50; i++) list.add("Term " + i);
        expectRejected(list, "One too many");
        try {
            new IngredientCheck("x".repeat(IngredientCheck.LIMIT + 1), list.terms());
            throw new AssertionError("Oversized label was checked");
        } catch (IllegalArgumentException expected) {
            // Never report a match verdict for part of a label.
        }

        IngredientCheck result = new IngredientCheck("MILK, milkweed, a+b, Shea\nButter, Z\u0307el",
            List.of("Milk", "a+b", "Shea Butter", "Żel", "butter", "Milkwe"));
        if (!result.found.equals(List.of("Milk", "a+b", "Shea Butter", "Żel", "butter"))
                || result.spans.size() != 4 || result.spans.get(0)[1] != 4)
            throw new AssertionError(result.found);
        if (!new IngredientCheck("geraniol2", List.of("Geraniol")).found.isEmpty())
            throw new AssertionError("Partial word");
        possible("Linalool", "Linaloal", "Linaloal", 1);
        possible("Avena Sativa", "Avena Safiva", "Avena Safiva", 1);
        possible("Ethylhexyl Palmitate", "Thylhexyl Palmitate", "Thylhexyl Palmitate", 1);
        possible("Benzyl Salicylate", "Benzy\nSalicylate", "Benzy\nSalicylate", 1);
        possible("Glycerin", "Glycern", "Glycern", 1);
        possible("Geraniol", "Geranilo", "Geranilo", 1);
        possible("Ethylhexyl", "Thylhexy", "Thylhexy", 2);
        possible("Geraniol", "geraniol2", null, 0);
        possible("Geraniol", "geraniolate", null, 0);
        possible("Milk", "Mlik", null, 0);
        possible("E 100", "E 101", null, 0);
        possible("Benzyl Salicylate", "Benzy, Salicylate", null, 0);
        possible("Linalool", "Linaloal, Linalool", null, 0);
        possible("Geraniol", "Aqua, Linaloal", null, 0);
        possible("orzechów", "orzechow", "orzechow", 1);
        possible("Geraniol", "Geraniollgi", null, 0);
        possible("Benzyl Salicylate", "Benzyl Salicylatx, Benzy Salicylate", "Benzyl Salicylatx", 1);
        possible("Ethylhexyl", "Thylhexy, Thylhexyl", "Thylhexyl", 1);
        IngredientCheck mixed = new IngredientCheck("Geraniol, Linaloal, Glycern", List.of("Geraniol", "Linalool"));
        if (!mixed.found.equals(List.of("Geraniol")) || mixed.possible.size() != 1 ||
            !mixed.possible.get(0).term().equals("Linalool") || mixed.spans.size() != 1)
            throw new AssertionError("Mixed exact and possible evidence");
        IngredientCheck repeated = new IngredientCheck("Linaloal, ".repeat(3000), List.of("Linalool"));
        if (repeated.possible.size() != 1 || repeated.possible.get(0).start() != 0)
            throw new AssertionError("Repeated evidence was not bounded");
    }
}
