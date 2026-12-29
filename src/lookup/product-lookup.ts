import { isValidGtin } from "../barcode/barcode";
import { t } from "../i18n";
import { MAX_LABEL_LENGTH } from "../watchlist/watchlist";

export const PROVIDERS = {
	beauty: {
		name: "Open Beauty Facts",
		origin: "https://world.openbeautyfacts.org",
	},
	food: { name: "Open Food Facts", origin: "https://world.openfoodfacts.org" },
} as const;
export type Provider = keyof typeof PROVIDERS;
const APP_NAME = "IngredientInspector";
const APP_VERSION = "0.0.0";
const CONTACT = "https://github.com/AdrianMoroz/ingredient-inspector";
const FIELDS = [
	"code",
	"product_type",
	"product_name",
	"brands",
	"quantity",
	"last_modified_t",
	"ingredients_text",
	"ingredients_text_lt",
	"ingredients_text_pl",
	"ingredients_text_en",
	"traces",
].join(",");
const MAX_RESPONSE_BYTES = 256 * 1024;

export type ProductRecord = {
	code: string;
	provider: Provider;
	name: string | null;
	brands: string | null;
	quantity: string | null;
	modified: string | null;
	labels: { label: string; text: string }[];
	traces: string | null;
};
export type LookupResult =
	| { kind: "found"; product: ProductRecord }
	| { kind: "not-found" }
	| { kind: "wrong-type" };
export type LookupErrorKind =
	"invalid" | "rate-limit" | "unavailable" | "bad-response";
export class LookupError extends Error {
	constructor(public readonly kind: LookupErrorKind) {
		super(kind);
	}
}

export function productUrl(provider: Provider, code: string): URL {
	if (!isValidGtin(code) || !Object.hasOwn(PROVIDERS, provider))
		throw new LookupError("invalid");
	const url = new URL(`/api/v3/product/${code}`, PROVIDERS[provider].origin);
	url.search = new URLSearchParams({
		product_type: provider,
		fields: FIELDS,
		app_name: APP_NAME,
		app_version: APP_VERSION,
		app_platform: "Web",
		comment: CONTACT,
	}).toString();
	return url;
}

function object(value: unknown): Record<string, unknown> | null {
	return value && typeof value === "object" && !Array.isArray(value)
		? (value as Record<string, unknown>)
		: null;
}
function text(value: unknown, limit: number): string | null {
	if (typeof value !== "string" || value.length > limit || !value.trim())
		return null;
	return value.trim();
}
function date(value: unknown): string | null {
	if (
		typeof value !== "number" ||
		!Number.isSafeInteger(value) ||
		value <= 0 ||
		value > 4102444800
	)
		return null;
	return new Date(value * 1000).toISOString().slice(0, 10);
}
function sameCode(value: unknown, code: string): boolean {
	return (
		typeof value === "string" &&
		isValidGtin(value) &&
		value.padStart(14, "0") === code.padStart(14, "0")
	);
}

export function parseProduct(
	payload: unknown,
	provider: Provider,
	code: string,
): ProductRecord {
	const root = object(payload);
	const product = object(root?.product);
	if (
		!root ||
		!product ||
		(root.status !== "success" && root.status !== "success_with_warnings") ||
		!sameCode(root.code, code) ||
		!sameCode(product.code, code) ||
		product.product_type !== provider
	) {
		throw new LookupError("bad-response");
	}
	const labels: ProductRecord["labels"] = [];
	for (const [field, label] of [
		["ingredients_text", t("Database default")],
		["ingredients_text_lt", t("Lithuanian")],
		["ingredients_text_pl", t("Polish")],
		["ingredients_text_en", t("English")],
	] as const) {
		const value = text(product[field], MAX_LABEL_LENGTH);
		if (value && !labels.some((item) => item.text === value))
			labels.push({ label, text: value });
	}
	return {
		code,
		provider,
		name: text(product.product_name, 500),
		brands: text(product.brands, 500),
		quantity: text(product.quantity, 100),
		modified: date(product.last_modified_t),
		labels,
		traces: text(product.traces, MAX_LABEL_LENGTH),
	};
}

async function boundedJson(response: Response): Promise<unknown> {
	if (
		!response.headers
			.get("content-type")
			?.toLowerCase()
			.includes("application/json") ||
		!response.body
	) {
		await response.body?.cancel();
		throw new LookupError("bad-response");
	}
	const reader = response.body.getReader();
	const decoder = new TextDecoder("utf-8", { fatal: true });
	let bytes = 0;
	let body = "";
	try {
		for (;;) {
			const { value, done } = await reader.read();
			if (done) break;
			bytes += value.byteLength;
			if (bytes > MAX_RESPONSE_BYTES) throw new LookupError("bad-response");
			body += decoder.decode(value, { stream: true });
		}
		body += decoder.decode();
		return JSON.parse(body);
	} catch {
		try {
			await reader.cancel();
		} catch {
			/* Already closed or aborted. */
		}
		throw new LookupError("bad-response");
	} finally {
		reader.releaseLock();
	}
}

export async function lookupProduct(
	provider: Provider,
	code: string,
	signal: AbortSignal,
	request: typeof fetch = fetch,
): Promise<LookupResult> {
	const url = productUrl(provider, code);
	const response = await request(url, {
		method: "GET",
		headers: { Accept: "application/json" },
		mode: "cors",
		credentials: "omit",
		redirect: "error",
		referrerPolicy: "no-referrer",
		cache: "no-store",
		signal,
	});
	if (response.status === 429 || response.status === 503) {
		await response.body?.cancel();
		throw new LookupError("rate-limit");
	}
	if (response.status === 404) {
		const payload = object(await boundedJson(response));
		if (payload?.status === "failure" && sameCode(payload.code, code)) {
			const id = object(payload.result)?.id;
			if (id === "product_not_found") return { kind: "not-found" };
			if (id === "product_found_with_a_different_product_type")
				return { kind: "wrong-type" };
		}
		throw new LookupError("bad-response");
	}
	if (!response.ok) {
		await response.body?.cancel();
		throw new LookupError("unavailable");
	}
	return {
		kind: "found",
		product: parseProduct(await boundedJson(response), provider, code),
	};
}

// Page-wide budget, shared by both providers and across component remounts.
// No barcode history is stored. Other tabs and shared IPs remain out of our control.
export class LookupBudget {
	private next = 0;
	reserve(now: number): boolean {
		if (now < this.next) return false;
		this.next = now + 6000;
		return true;
	}
	pause(now: number, ms: number) {
		this.next = Math.max(this.next, now + ms);
	}
}
export const lookupBudget = new LookupBudget();
