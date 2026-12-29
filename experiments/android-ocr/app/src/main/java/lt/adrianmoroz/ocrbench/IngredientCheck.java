package lt.adrianmoroz.ocrbench;

import java.text.Normalizer;
import java.util.*;
import java.util.regex.*;

/** Exact whole terms and separate, unconfirmed OCR suggestions. */
final class IngredientCheck {
    private static final String WORD = "[\\p{L}\\p{M}\\p{N}]";
    static final int LIMIT = 32000;
    final String text;
    final List<String> found = new ArrayList<>();
    final List<int[]> spans = new ArrayList<>();
    final List<Possible> possible = new ArrayList<>();

    static String normalize(String s) {
        return Normalizer.normalize(s, Normalizer.Form.NFC).replaceAll("\\s+", " ").trim();
    }

    IngredientCheck(String source, Collection<String> terms) {
        if (source.length() > LIMIT) throw new IllegalArgumentException("Label too long");
        text = Normalizer.normalize(source, Normalizer.Form.NFC);
        BitSet marked = new BitSet(text.length());
        int checked = 0;
        for (String term : terms) {
            if (checked++ >= 50) break;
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
        findPossible(terms);
        for (int i = marked.nextSetBit(0); i >= 0; i = marked.nextSetBit(i)) {
            int end = marked.nextClearBit(i);
            spans.add(new int[]{i, end});
            i = end;
        }
    }

    record Possible(String term, int start, int end, int distance) {}
    private record Token(int start, int end, String folded, int[] chars) {}
    private static final Pattern TOKENS = Pattern.compile("[\\p{L}\\p{M}\\p{N}]+");
    private static final Pattern LETTERS = Pattern.compile("[\\p{L}\\p{M}]+");
    // Match the browser's Unicode whitespace set, including NBSP and BOM.
    private static final Pattern SPACE = Pattern.compile("[\\s\\u00A0\\u1680\\u2000-\\u200A\\u2028\\u2029\\u202F\\u205F\\u3000\\uFEFF]+");

    private static int allowance(int length) {
        return length < 5 ? 0 : length < 10 ? 1 : 2;
    }

    /** Banded optimal string alignment; an adjacent transposition costs one. */
    private static int distance(int[] a, int[] b, int limit) {
        int outside = limit + 1;
        if (Math.abs(a.length - b.length) > limit) return outside;
        // The common single-edit case needs no allocation.
        if (limit == 1) {
            int i = 0, shared = Math.min(a.length, b.length);
            while (i < shared && a[i] == b[i]) i++;
            if (i == shared) return Math.abs(a.length - b.length);
            if (a.length == b.length) {
                if (i + 1 < shared && a[i] == b[i + 1] && a[i + 1] == b[i]) i += 2;
                else i++;
                while (i < shared && a[i] == b[i]) i++;
                return i == shared ? 1 : outside;
            }
            int[] shorter = a.length < b.length ? a : b;
            int[] longer = a.length < b.length ? b : a;
            while (i < shorter.length && shorter[i] == longer[i + 1]) i++;
            return i == shorter.length ? 1 : outside;
        }
        int[] older = new int[b.length + 1], previous = new int[b.length + 1], current = new int[b.length + 1];
        Arrays.fill(older, outside);
        Arrays.fill(previous, outside);
        for (int j = 0; j <= Math.min(b.length, limit); j++) previous[j] = j;
        for (int i = 1; i <= a.length; i++) {
            Arrays.fill(current, outside);
            if (i <= limit) current[0] = i;
            for (int j = Math.max(1, i - limit); j <= Math.min(b.length, i + limit); j++) {
                int cost = Math.min(Math.min(previous[j] + 1, current[j - 1] + 1),
                    previous[j - 1] + (a[i - 1] == b[j - 1] ? 0 : 1));
                if (i > 1 && j > 1 && a[i - 1] == b[j - 2] && a[i - 2] == b[j - 1])
                    cost = Math.min(cost, older[j - 2] + 1);
                current[j] = Math.min(outside, cost);
            }
            int[] reuse = older;
            older = previous;
            previous = current;
            current = reuse;
        }
        return previous[b.length];
    }

    private void findPossible(Collection<String> terms) {
        if (found.size() == terms.size()) return;
        List<Token> tokens = new ArrayList<>();
        Matcher matcher = TOKENS.matcher(text);
        while (matcher.find()) {
            String raw = matcher.group();
            String folded = raw.toLowerCase(Locale.ROOT);
            int[] chars = raw.length() <= 102 && LETTERS.matcher(raw).matches()
                    ? folded.codePoints().toArray() : null;
            tokens.add(new Token(matcher.start(), matcher.end(), folded, chars));
        }
        int checked = 0;
        for (String term : terms) {
            if (checked++ >= 50) break;
            if (found.contains(term) || term.length() > 100) continue;
            String name = SPACE.matcher(Normalizer.normalize(term, Normalizer.Form.NFC)).replaceAll(" ").trim();
            String[] words = name.split(" ");
            boolean eligible = true;
            String[] folded = new String[words.length];
            int[][] chars = new int[words.length][];
            int total = 0;
            for (int j = 0; j < words.length; j++) {
                if (!LETTERS.matcher(words[j]).matches()) { eligible = false; break; }
                folded[j] = words[j].toLowerCase(Locale.ROOT);
                chars[j] = folded[j].codePoints().toArray();
                total += chars[j].length;
            }
            int budget = allowance(total);
            if (!eligible || budget == 0) continue;
            Possible best = null;
            for (int i = 0; i + words.length <= tokens.size(); i++) {
                int cost = 0;
                boolean valid = true;
                for (int j = 0; j < words.length; j++) {
                    Token token = tokens.get(i + j);
                    if (token.chars == null || (j > 0 &&
                        !SPACE.matcher(text.substring(tokens.get(i + j - 1).end, token.start)).matches())) {
                        valid = false; break;
                    }
                    if (token.folded.equals(folded[j])) continue;
                    int limit = Math.min(allowance(chars[j].length), budget - cost);
                    if (limit == 0) { valid = false; break; }
                    int edits = distance(chars[j], token.chars, limit);
                    if (edits > limit) { valid = false; break; }
                    cost += edits;
                    if (best != null && cost > best.distance) { valid = false; break; }
                }
                if (valid && cost > 0 && (best == null || cost < best.distance)) {
                    best = new Possible(term, tokens.get(i).start, tokens.get(i + words.length - 1).end, cost);
                    if (cost == 1) break;
                }
            }
            if (best != null) possible.add(best);
        }
    }
}
