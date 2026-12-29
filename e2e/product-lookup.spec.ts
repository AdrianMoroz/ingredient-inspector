import { expect, test } from "@playwright/test";

const code = "4006381333931";
const provider = "https://world.openbeautyfacts.org";
const fixture = {
	status: "success",
	code,
	product: {
		code,
		product_type: "beauty",
		product_name: "Test cream",
		ingredients_text: "Aqua, Geraniol",
		traces: "Linalool",
		last_modified_t: 1700000000,
	},
};

test("explicit barcode lookup uses only the chosen provider and matches locally", async ({
	page,
}) => {
	const requests: string[] = [];
	await page.route("https://world.openbeautyfacts.org/**", async (route) => {
		const request = route.request();
		requests.push(request.url());
		expect(request.method()).toBe("GET");
		expect(request.postData()).toBeNull();
		expect(request.headers().cookie).toBeUndefined();
		await route.fulfill({
			json: fixture,
			headers: { "access-control-allow-origin": "*" },
		});
	});
	await page.route("https://world.openfoodfacts.org/**", (route) =>
		route.abort(),
	);
	await page.goto("/");
	await page.getByRole("button", { name: "My watchlist (0)" }).click();
	await page.getByLabel("Ingredient name").fill("Geraniol");
	await page.getByRole("button", { name: "Add ingredient" }).click();
	await page.getByRole("button", { name: "Barcode", exact: true }).click();
	await page.getByLabel("Retail barcode (GTIN)").fill(code);
	await page.getByRole("button", { name: "Validate barcode" }).click();
	expect(requests).toEqual([]);
	await page.getByRole("button", { name: "Look up barcode" }).click();
	await expect(page.getByRole("heading", { name: "Test cream" })).toBeVisible();
	await expect(page.getByText("Matches found: Geraniol")).toBeVisible();
	await expect(page.locator("mark")).toHaveText("Geraniol");
	await expect(
		page.getByText("Database-reported trace information"),
	).toBeVisible();
	expect(requests).toHaveLength(1);
	const url = new URL(requests[0]);
	expect(url.origin).toBe(provider);
	expect(url.pathname).toBe(`/api/v3/product/${code}`);
	expect(url.href).not.toContain("Geraniol");
	expect(await page.evaluate(() => JSON.stringify(localStorage))).not.toContain(
		"Test cream",
	);
	await page.getByLabel("Retail barcode (GTIN)").fill("3017620422003");
	await expect(
		page.getByRole("heading", { name: "Test cream" }),
	).not.toBeVisible();
});

test("handles a rate limit without retrying and offers manual fallback", async ({
	page,
}) => {
	let requests = 0;
	await page.route("https://world.openfoodfacts.org/**", async (route) => {
		requests++;
		await route.fulfill({
			status: 429,
			body: "",
			headers: { "access-control-allow-origin": "*" },
		});
	});
	await page.route("https://world.openbeautyfacts.org/**", (route) =>
		route.abort(),
	);
	await page.goto("/");
	await page.getByRole("button", { name: "Scan a barcode" }).click();
	await page.getByLabel("Retail barcode (GTIN)").fill(code);
	await page.getByLabel("Product type").selectOption("food");
	await page.getByRole("button", { name: "Look up barcode" }).click();
	await expect(
		page.getByText("The provider is busy or rate-limiting requests.", {
			exact: false,
		}),
	).toBeVisible();
	await page.getByRole("button", { name: "Look up barcode" }).click();
	await expect(
		page.getByText("Please wait before another lookup."),
	).toBeVisible();
	expect(requests).toBe(1);
	await page
		.getByRole("button", { name: "Check the physical label instead" })
		.click();
	await expect(
		page.getByLabel("Ingredient text (review and edit)"),
	).toBeEnabled();
});

test("missing records do not produce a no-match verdict", async ({ page }) => {
	await page.route("https://world.openbeautyfacts.org/**", (route) =>
		route.fulfill({
			status: 404,
			json: { status: "failure", code, result: { id: "product_not_found" } },
			headers: { "access-control-allow-origin": "*" },
		}),
	);
	await page.goto("/");
	await page.getByRole("button", { name: "Scan a barcode" }).click();
	await page.getByLabel("Retail barcode (GTIN)").fill(code);
	await page.getByRole("button", { name: "Look up barcode" }).click();
	await expect(
		page.getByText("No record found in the selected database."),
	).toBeVisible();
	await expect(
		page.getByText("No watchlist terms detected in the available text."),
	).not.toBeVisible();
});

test("barcode handoff prefills locally without an API request", async ({
	page,
}) => {
	const requests: string[] = [];
	await page.route("https://world.openbeautyfacts.org/**", async (route) => {
		requests.push(route.request().url());
		await route.fulfill({ json: fixture });
	});
	await page.goto(`/#barcode=${code}`);
	await expect(page.getByLabel("Retail barcode (GTIN)")).toHaveValue(code);
	await expect(
		page.getByRole("status", { name: "Barcode result" }),
	).toContainText("No product lookup performed");
	expect(new URL(page.url()).hash).toBe("");
	expect(requests).toEqual([]);
	await page.getByRole("button", { name: "Clear barcode" }).click();
	await expect(page.getByLabel("Retail barcode (GTIN)")).toHaveValue("");
	await expect(
		page.getByRole("button", { name: "Look up barcode" }),
	).toBeDisabled();
});
