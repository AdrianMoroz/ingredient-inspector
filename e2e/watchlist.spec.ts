import { expect, test } from "@playwright/test";

test("persists local terms, highlights evidence, and never saves label text", async ({
	page,
}) => {
	const external: string[] = [];
	page.context().on("request", (request) => {
		if (!request.url().startsWith("http://127.0.0.1:4173/"))
			external.push(request.url());
	});
	await page.goto("/");
	await page.getByRole("button", { name: "My watchlist (0)" }).click();
	await page.getByLabel("Ingredient name").fill("Geraniol");
	await page.getByRole("button", { name: "Add ingredient" }).click();
	await page.reload();
	await page.getByRole("button", { name: "My watchlist (1)" }).click();
	await expect(
		page.getByRole("button", { name: "Remove Geraniol" }),
	).toBeVisible();
	await page.getByRole("button", { name: "Photograph ingredients" }).click();
	await expect(
		page.getByText("Insufficient information — no ingredient text to inspect."),
	).toBeVisible();
	const text = page.getByLabel("Ingredient text (review and edit)");
	await text.fill("Aqua, GERANIOL, <script>test</script>");
	await expect(page.getByText("Matches found: Geraniol")).toBeVisible();
	await expect(page.locator("mark")).toHaveText("GERANIOL");
	await expect(page.locator(".text-evidence")).toContainText(
		"<script>test</script>",
	);
	await text.fill("Aqua, Linalool");
	await expect(
		page.getByText("No watchlist terms detected in the available text."),
	).toBeVisible();
	expect(await page.evaluate(() => JSON.stringify(localStorage))).not.toContain(
		"Linalool",
	);
	await page.getByRole("button", { name: "My watchlist (1)" }).click();
	await page.getByRole("button", { name: "Remove Geraniol" }).click();
	await page.reload();
	await expect(
		page.getByRole("button", { name: "My watchlist (0)" }),
	).toBeVisible();
	expect(external).toEqual([]);
});

test("supports a session watchlist when the browser blocks storage", async ({
	page,
}) => {
	await page.addInitScript(() =>
		Object.defineProperty(window, "localStorage", {
			get() {
				throw new DOMException("Blocked", "SecurityError");
			},
		}),
	);
	await page.goto("/");
	await page.getByRole("button", { name: "My watchlist (0)" }).click();
	await expect(
		page.getByText(
			"Browser storage is unavailable. Changes may be lost when you leave.",
		),
	).toBeVisible();
	await page.getByLabel("Ingredient name").fill("Geraniol");
	await page.getByRole("button", { name: "Add ingredient" }).click();
	await page.getByRole("button", { name: "Photograph ingredients" }).click();
	await page.getByLabel("Ingredient text (review and edit)").fill("Geraniol");
	await expect(page.getByText("Matches found: Geraniol")).toBeVisible();
});

test("mobile home loads the local illustration and supports keyboard review", async ({
	page,
}) => {
	await page.setViewportSize({ width: 320, height: 740 });
	await page.goto("/");
	await expect
		.poll(() =>
			page
				.locator("header img")
				.evaluate((img: HTMLImageElement) => img.naturalWidth),
		)
		.toBeGreaterThan(0);
	await page.getByRole("button", { name: "My watchlist (0)" }).click();
	await page.getByLabel("Ingredient name").fill("Geraniol");
	await page.getByRole("button", { name: "Add ingredient" }).click();
	await page.getByRole("button", { name: "← Home" }).click();
	await page.getByRole("button", { name: "Paste or type text" }).press("Enter");
	await expect(
		page.getByRole("heading", { name: "Enter ingredients" }),
	).toBeFocused();
	await page
		.getByLabel("Ingredient text (review and edit)")
		.fill("Water, geraniol");
	await page.getByRole("button", { name: "Check ingredients" }).press("Enter");
	await expect(page.locator("#inspection")).toBeFocused();
	await expect(page.locator("mark")).toHaveText("geraniol");
	await expect(page.locator("mark")).toHaveCSS(
		"text-decoration-line",
		"underline",
	);
	expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(
		320,
	);
	await page.getByRole("button", { name: "Check another label" }).click();
	await page.getByRole("button", { name: "Paste or type text" }).click();
	await expect(page.locator("textarea")).toHaveValue("");
});

test("oversized labels stay editable and never show a partial verdict", async ({
	page,
}) => {
	await page.goto("/");
	await page.getByRole("button", { name: "My watchlist (0)" }).click();
	await page.getByLabel("Ingredient name").fill("Geraniol");
	await page.getByRole("button", { name: "Add ingredient" }).click();
	await page.getByRole("button", { name: "Paste or type text" }).click();
	const input = page.getByLabel("Ingredient text (review and edit)");
	const longLabel = `${"Aqua, ".repeat(5400)}Geraniol`;
	await input.fill(longLabel);
	await expect(input).toHaveValue(longLabel);
	await expect(page.getByRole("alert")).toContainText("32,000");
	await expect(page.locator("#inspection")).toHaveCount(0);
	await input.fill("Aqua, Geraniol");
	await expect(page.locator("mark")).toHaveText("Geraniol");
});
