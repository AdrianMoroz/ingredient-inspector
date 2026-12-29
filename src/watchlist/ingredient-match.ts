import { possibleIngredients } from "./possible-match";
import { MAX_LABEL_LENGTH, MAX_TERMS, normalizeTerm } from "./watchlist";

type Span = { start: number; end: number };
export type IngredientMatch = Span & { term: string };

export function inspectIngredients(source: string, terms: readonly string[]) {
	// NFC preserves visual text while making canonically equivalent characters comparable.
	const truncated = source.length > MAX_LABEL_LENGTH;
	let limited = source.slice(0, MAX_LABEL_LENGTH);
	// A cut-off word must not be reported as a complete ingredient.
	if (truncated && /^[\p{L}\p{M}\p{N}]/u.test(source.slice(MAX_LABEL_LENGTH))) {
		limited = limited.replace(/[\p{L}\p{M}\p{N}]+$/u, "");
	}
	const text = limited.normalize("NFC");
	const matches: IngredientMatch[] = [];
	for (const term of terms.slice(0, MAX_TERMS)) {
		const normalized = normalizeTerm(term);
		if (!normalized) continue;
		const literal = normalized
			.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")
			.replace(/ /g, "\\s+");
		// Unicode letter/mark/number boundaries, without lookbehind for older browsers.
		const pattern = new RegExp(
			`(^|[^\\p{L}\\p{M}\\p{N}])(${literal})(?![\\p{L}\\p{M}\\p{N}])`,
			"giu",
		);
		for (const match of text.matchAll(pattern)) {
			const start = match.index + match[1].length;
			matches.push({ term, start, end: start + match[2].length });
		}
	}
	matches.sort((a, b) => a.start - b.start || b.end - a.end);
	const spans: Span[] = [];
	for (const match of matches) {
		const last = spans.at(-1);
		if (last && match.start < last.end)
			last.end = Math.max(last.end, match.end);
		else spans.push({ start: match.start, end: match.end });
	}
	const found = new Set(matches.map((match) => match.term));
	return {
		text,
		found: terms.filter((term) => found.has(term)),
		spans,
		possible: truncated
			? []
			: possibleIngredients(text, terms.slice(0, MAX_TERMS), found),
		truncated,
	};
}
