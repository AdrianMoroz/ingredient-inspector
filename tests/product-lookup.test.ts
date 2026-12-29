import { describe, expect, it, vi } from "vitest";
import {
	LookupBudget,
	lookupProduct,
	parseProduct,
	productUrl,
} from "../src/lookup/product-lookup";

const code = "4006381333931";
const product = {
	code,
	product_type: "beauty",
	product_name: "Test cream",
	brands: "Test brand",
	quantity: "50 ml",
	ingredients_text: "Aqua, Geraniol",
	ingredients_text_en: "Aqua, Geraniol",
	ingredients_text_lt: "Vanduo, Geraniolis",
	ingredients_text_pl: "Woda, geraniol",
	last_modified_t: 1700000000,
	traces: "Linalool",
};
const payload = { status: "success", code, product };
const json = (body: unknown, status = 200) =>
	new Response(JSON.stringify(body), {
		status,
		headers: { "content-type": "application/json" },
	});
const signal = () => new AbortController().signal;

describe("product lookup adapter", () => {
	it("only constructs a fixed provider URL with explicit fields and app identification", () => {
		const url = productUrl("beauty", code);
		expect(url.origin).toBe("https://world.openbeautyfacts.org");
		expect(url.pathname).toBe(`/api/v3/product/${code}`);
		expect(url.searchParams.get("product_type")).toBe("beauty");
		expect(url.searchParams.get("app_name")).toBe("IngredientInspector");
		expect(url.searchParams.get("comment")).toContain(
			"github.com/AdrianMoroz/ingredient-inspector",
		);
		expect(url.searchParams.get("fields")).toContain("ingredients_text_lt");
		expect(url.searchParams.has("app_uuid")).toBe(false);
		expect(productUrl("food", code).origin).toBe(
			"https://world.openfoodfacts.org",
		);
		expect(() => productUrl("beauty", "123")).toThrow();
	});
	it("deduplicates label variants and keeps trace information separate", () => {
		const result = parseProduct(payload, "beauty", code);
		expect(result.labels.map((label) => label.label)).toEqual([
			"Database default",
			"Lithuanian",
			"Polish",
		]);
		expect(result.traces).toBe("Linalool");
		expect(result.modified).toBe("2023-11-14");
	});
	it("rejects incorrect product codes, categories, and failure envelopes", () => {
		for (const bad of [
			null,
			{},
			{ ...payload, code: "3017620422003" },
			{ ...payload, product: { ...product, product_type: "food" } },
			{ ...payload, status: "failure" },
		]) {
			expect(() => parseProduct(bad, "beauty", code)).toThrow();
		}
	});
	it("accepts equivalent zero-padded GTINs without losing leading zeros", () => {
		expect(
			parseProduct(
				{
					...payload,
					code: `0${code}`,
					product: { ...product, code: `0${code}` },
				},
				"beauty",
				code,
			).code,
		).toBe(code);
	});
	it("treats missing or malformed optional fields as unavailable", () => {
		const result = parseProduct(
			{
				...payload,
				product: {
					code,
					product_type: "beauty",
					product_name: [],
					ingredients_text: "x".repeat(32001),
					traces: {},
					last_modified_t: "not date",
				},
			},
			"beauty",
			code,
		);
		expect(result.name).toBeNull();
		expect(result.labels).toEqual([]);
		expect(result.traces).toBeNull();
		expect(result.modified).toBeNull();
	});
	it("uses an explicitly identified cookie-free GET, no redirect, no referrer and no cache", async () => {
		const fetcher = vi.fn<typeof fetch>().mockResolvedValue(json(payload));
		expect((await lookupProduct("beauty", code, signal(), fetcher)).kind).toBe(
			"found",
		);
		expect(fetcher).toHaveBeenCalledWith(
			expect.any(URL),
			expect.objectContaining({
				method: "GET",
				credentials: "omit",
				redirect: "error",
				referrerPolicy: "no-referrer",
				cache: "no-store",
				mode: "cors",
				headers: { Accept: "application/json" },
			}),
		);
	});
	it("distinguishes not found and mismatched type from generic errors", async () => {
		for (const [id, kind] of [
			["product_not_found", "not-found"],
			["product_found_with_a_different_product_type", "wrong-type"],
		]) {
			const fetcher = vi
				.fn<typeof fetch>()
				.mockResolvedValue(
					json({ status: "failure", result: { id }, code }, 404),
				);
			expect(await lookupProduct("beauty", code, signal(), fetcher)).toEqual({
				kind,
			});
		}
		const fetcher = vi.fn<typeof fetch>().mockResolvedValue(json({}, 404));
		await expect(
			lookupProduct("beauty", code, signal(), fetcher),
		).rejects.toMatchObject({ kind: "bad-response" });
	});
	it("distinguishes provider limits without automatic retry", async () => {
		for (const status of [429, 503]) {
			const fetcher = vi
				.fn<typeof fetch>()
				.mockResolvedValue(new Response("", { status }));
			await expect(
				lookupProduct("beauty", code, signal(), fetcher),
			).rejects.toMatchObject({ kind: "rate-limit" });
			expect(fetcher).toHaveBeenCalledTimes(1);
		}
	});
	it("rejects oversized or non-JSON responses", async () => {
		for (const response of [
			new Response("<html>", { headers: { "content-type": "text/html" } }),
			json({ data: "x".repeat(270000) }),
		]) {
			await expect(
				lookupProduct(
					"beauty",
					code,
					signal(),
					vi.fn<typeof fetch>().mockResolvedValue(response),
				),
			).rejects.toMatchObject({ kind: "bad-response" });
		}
	});
	it("prevents rapid requests and supports longer cooldowns", () => {
		const budget = new LookupBudget();
		expect(budget.reserve(0)).toBe(true);
		expect(budget.reserve(5999)).toBe(false);
		expect(budget.reserve(6000)).toBe(true);
		budget.pause(6000, 60000);
		expect(budget.reserve(65999)).toBe(false);
		expect(budget.reserve(66000)).toBe(true);
	});
});
