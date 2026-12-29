// Watchlist-only OCR suggestions; never modify text or promote a suggestion to an exact hit.
export type PossibleMatch = {
	term: string;
	start: number;
	end: number;
	distance: number;
};

const letters = /^[\p{L}\p{M}]+$/u;
const whitespace = /^\s+$/u;
const allowance = (length: number) => (length < 5 ? 0 : length < 10 ? 1 : 2);

// Banded optimal string alignment (adjacent transpositions count as one edit).
// Return limit + 1 for distances outside the band.
function distance(a: string[], b: string[], limit: number): number {
	const outside = limit + 1;
	if (Math.abs(a.length - b.length) > limit) return outside;
	// The common single-edit case needs no allocation.
	if (limit === 1) {
		let i = 0;
		const shared = Math.min(a.length, b.length);
		while (i < shared && a[i] === b[i]) i++;
		if (i === shared) return Math.abs(a.length - b.length);
		if (a.length === b.length) {
			if (i + 1 < shared && a[i] === b[i + 1] && a[i + 1] === b[i]) {
				i += 2;
			} else i++;
			while (i < shared && a[i] === b[i]) i++;
			return i === shared ? 1 : outside;
		}
		const shorter = a.length < b.length ? a : b;
		const longer = a.length < b.length ? b : a;
		while (i < shorter.length && shorter[i] === longer[i + 1]) i++;
		return i === shorter.length ? 1 : outside;
	}
	let older = new Uint8Array(b.length + 1).fill(outside);
	let previous = new Uint8Array(b.length + 1).fill(outside);
	let current = new Uint8Array(b.length + 1).fill(outside);
	for (let j = 0; j <= Math.min(b.length, limit); j++) previous[j] = j;
	for (let i = 1; i <= a.length; i++) {
		const start = Math.max(1, i - limit);
		const end = Math.min(b.length, i + limit);
		current.fill(outside);
		if (i <= limit) current[0] = i;
		for (let j = start; j <= end; j++) {
			let cost = Math.min(
				previous[j] + 1,
				current[j - 1] + 1,
				previous[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1),
			);
			if (
				i > 1 &&
				j > 1 &&
				a[i - 1] === b[j - 2] &&
				a[i - 2] === b[j - 1]
			)
				cost = Math.min(cost, older[j - 2] + 1);
			current[j] = Math.min(outside, cost);
		}
		const reuse = older;
		older = previous;
		previous = current;
		current = reuse;
	}
	return previous[b.length];
}

export function possibleIngredients(
	text: string,
	terms: readonly string[],
	exact: ReadonlySet<string>,
): PossibleMatch[] {
	if (!terms.some((term) => !exact.has(term))) return [];
	// Tokenize numbers with letters so "geraniol2" cannot be a fuzzy word.
	const tokens = Array.from(text.matchAll(/[\p{L}\p{M}\p{N}]+/gu), (match) => ({
		start: match.index,
		end: match.index + match[0].length,
		folded: match[0].toLowerCase(),
		chars:
			match[0].length <= 102 && letters.test(match[0])
				? Array.from(match[0].toLowerCase())
				: null,
	}));
	const result: PossibleMatch[] = [];
	for (const term of terms) {
		if (exact.has(term) || term.length > 100) continue;
		const words = term.normalize("NFC").trim().split(/\s+/u);
		if (!words.every((word) => letters.test(word))) continue;
		const folded = words.map((word) => word.toLowerCase());
		const chars = folded.map((word) => Array.from(word));
		const budget = allowance(chars.reduce((n, word) => n + word.length, 0));
		if (!budget) continue;
		let best: PossibleMatch | undefined;
		for (let i = 0; i + words.length <= tokens.length; i++) {
			let cost = 0;
			let valid = true;
			for (let j = 0; j < words.length; j++) {
				const token = tokens[i + j];
				if (
					!token.chars ||
					(j > 0 &&
						!whitespace.test(text.slice(tokens[i + j - 1].end, token.start)))
				) {
					valid = false;
					break;
				}
				if (token.folded === folded[j]) continue;
				const limit = Math.min(allowance(chars[j].length), budget - cost);
				if (!limit) {
					valid = false;
					break;
				}
				const edits = distance(chars[j], token.chars, limit);
				if (edits > limit) {
					valid = false;
					break;
				}
				cost += edits;
				if (cost > (best?.distance ?? budget)) {
					valid = false;
					break;
				}
			}
			if (valid && cost > 0 && (!best || cost < best.distance)) {
				best = {
					term,
					start: tokens[i].start,
					end: tokens[i + words.length - 1].end,
					distance: cost,
				};
				if (cost === 1) break;
			}
		}
		if (best) result.push(best);
	}
	return result;
}
