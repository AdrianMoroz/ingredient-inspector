import lt from "./lt";
import pl from "./pl";

export const languages = { en: "English", lt: "Lietuvių", pl: "Polski" };
export type Language = keyof typeof languages;
type Message = keyof typeof lt;
const catalogs: Record<Exclude<Language, "en">, Record<Message, string>> = {
	lt,
	pl,
};
const key = "ingredient-inspector.language";
export function isLanguage(value: unknown): value is Language {
	return value === "en" || value === "lt" || value === "pl";
}
export function preferredLanguage(): Language {
	try {
		const saved = localStorage.getItem(key);
		if (isLanguage(saved)) return saved;
	} catch {
		/* Storage can be disabled. */
	}
	const device = navigator.language?.split("-")[0];
	return isLanguage(device) ? device : "en";
}
let current: Language = "en";
export function selectLanguage(next: Language, persist = true) {
	current = next;
	document.documentElement.lang = next;
	if (persist) {
		try {
			localStorage.setItem(key, next);
		} catch {
			/* Keep the selection for this session. */
		}
	}
}
export function t(message: Message, ...args: (string | number | undefined)[]) {
	const format = current === "en" ? message : catalogs[current][message];
	return format.replace(/\{(\d+)\}/g, (_, index) =>
		String(args[Number(index)] ?? ""),
	);
}
