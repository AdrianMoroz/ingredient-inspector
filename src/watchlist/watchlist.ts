import { t } from "../i18n";
export const WATCHLIST_KEY = "ingredient-inspector.watchlist.v1";
export const MAX_TERMS = 50;
export const MAX_TERM_LENGTH = 100;
export const MAX_LABEL_LENGTH = 32000;
const MAX_STORED_LENGTH = 32000;
export type Watchlist = string[];
export type StoredWatchlist = {
	terms: Watchlist;
	status: "ok" | "unavailable" | "invalid";
};

export function normalizeTerm(value: string): string {
	return value.normalize("NFC").trim().replace(/\s+/gu, " ");
}

export function addTerm(terms: Watchlist, value: string): Watchlist {
	const term = normalizeTerm(value);
	if (
		!term ||
		term.length > MAX_TERM_LENGTH ||
		!/[\p{L}\p{N}]/u.test(term) ||
		/[\p{Cc}\p{Cf}]/u.test(term)
	)
		throw new Error(t("Enter an ingredient name (1–100 characters)."));
	if (terms.some((item) => item.toLowerCase() === term.toLowerCase()))
		throw new Error(t("This ingredient is already on your watchlist."));
	if (terms.length >= MAX_TERMS)
		throw new Error(t("The watchlist is limited to 50 ingredients."));
	return [...terms, term];
}

export function decodeWatchlist(raw: string): Watchlist {
	if (raw.length > MAX_STORED_LENGTH) throw new Error("Watchlist too large");
	const data: unknown = JSON.parse(raw);
	if (
		!data ||
		typeof data !== "object" ||
		!("version" in data) ||
		data.version !== 1 ||
		!("terms" in data) ||
		!Array.isArray(data.terms) ||
		data.terms.length > MAX_TERMS
	)
		throw new Error("Invalid watchlist");
	let terms: Watchlist = [];
	for (const term of data.terms) {
		if (typeof term !== "string") throw new Error("Invalid ingredient");
		terms = addTerm(terms, term);
	}
	return terms;
}

export function readWatchlist(
	getStorage: () => Pick<Storage, "getItem">,
): StoredWatchlist {
	let raw: string | null;
	try {
		raw = getStorage().getItem(WATCHLIST_KEY);
	} catch {
		return { terms: [], status: "unavailable" };
	}
	if (raw === null) return { terms: [], status: "ok" };
	try {
		return { terms: decodeWatchlist(raw), status: "ok" };
	} catch {
		return { terms: [], status: "invalid" };
	}
}

export function writeWatchlist(
	getStorage: () => Pick<Storage, "setItem" | "removeItem">,
	terms: Watchlist,
): boolean {
	try {
		const storage = getStorage();
		if (terms.length === 0) storage.removeItem(WATCHLIST_KEY);
		else storage.setItem(WATCHLIST_KEY, JSON.stringify({ version: 1, terms }));
		return true;
	} catch {
		return false;
	}
}
