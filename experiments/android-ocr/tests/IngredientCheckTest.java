package lt.adrianmoroz.ocrbench;

import java.util.List;

public final class IngredientCheckTest {
    public static void main(String[] args) {
        IngredientCheck result = new IngredientCheck("MILK, milkweed, a+b, Shea\nButter, Z\u0307el",
            List.of("Milk", "a+b", "Shea Butter", "Żel", "butter", "Milkwe"));
        if (!result.found.equals(List.of("Milk", "a+b", "Shea Butter", "Żel", "butter"))
                || result.spans.size() != 4 || result.spans.get(0)[1] != 4)
            throw new AssertionError(result.found);
        if (!new IngredientCheck("geraniol2", List.of("Geraniol")).found.isEmpty())
            throw new AssertionError("Partial word");
    }
}
