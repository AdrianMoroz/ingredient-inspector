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
    }
}
