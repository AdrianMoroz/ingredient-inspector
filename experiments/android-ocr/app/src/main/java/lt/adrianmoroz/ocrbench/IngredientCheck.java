package lt.adrianmoroz.ocrbench;

import java.text.Normalizer;
import java.util.*;
import java.util.regex.*;

/** Literal, case-insensitive whole terms, including multiline ingredient names. */
final class IngredientCheck {
    private static final String WORD = "[\\p{L}\\p{M}\\p{N}]";
    static final int LIMIT = 32000;
    final String text;
    final List<String> found = new ArrayList<>();
    final List<int[]> spans = new ArrayList<>();

    static String normalize(String s) {
        return Normalizer.normalize(s, Normalizer.Form.NFC).replaceAll("\\s+", " ").trim();
    }

    IngredientCheck(String source, Collection<String> terms) {
        if (source.length() > LIMIT) throw new IllegalArgumentException("Label too long");
        text = Normalizer.normalize(source, Normalizer.Form.NFC);
        BitSet marked = new BitSet(text.length());
        for (String term : terms) {
            String name = normalize(term);
            if (name.isEmpty()) continue;
            StringJoiner literal = new StringJoiner("\\s++");
            for (String word : name.split(" ")) literal.add(Pattern.quote(word));
            Matcher m = Pattern.compile("(?<!"+WORD+")"+literal+"(?!"+WORD+")",
                Pattern.CASE_INSENSITIVE | Pattern.UNICODE_CASE).matcher(text);
            boolean seen = false;
            while (m.find()) {
                marked.set(m.start(), m.end());
                seen = true;
            }
            if (seen) found.add(term);
        }
        for (int i = marked.nextSetBit(0); i >= 0; i = marked.nextSetBit(i)) {
            int end = marked.nextClearBit(i);
            spans.add(new int[]{i, end});
            i = end;
        }
    }
}
