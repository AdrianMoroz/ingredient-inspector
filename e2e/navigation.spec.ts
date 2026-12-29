import { expect, test } from "@playwright/test";

test("Back restores drafts and Forward revisits the watchlist without storing label text", async ({
	page,
}) => {
	await page.goto("/");
	const home = page.getByRole("heading", { name: "Check a label" });
	const input = page.locator("#ingredient-text");
	await page.getByRole("button", { name: "Paste or type text" }).click();
	await input.fill("Aqua, Geraniol");
	await page.getByRole("button", { name: "My watchlist (0)" }).click();
	await page.getByLabel("Ingredient name").fill("Geraniol");
	await page.getByRole("button", { name: "Add ingredient" }).click();
	await page.goBack();
	await expect(input).toHaveValue("Aqua, Geraniol");
	await expect(page.locator("mark")).toHaveText("Geraniol");
	expect(
		await page.evaluate(() => JSON.stringify(history.state)),
	).not.toContain("Geraniol");
	await page.goForward();
	await expect(page.getByLabel("Ingredient name")).toBeVisible();
	await page.goBack();
	await page.goBack();
	await expect(home).toBeVisible();
});

test("Home unwinds tools and allows leaving without an extra Back press", async ({
	page,
}) => {
	await page.goto("/manifest.webmanifest");
	await page.goto("/");
	await page.getByRole("button", { name: "Photograph ingredients" }).click();
	await page.getByRole("button", { name: "Barcode", exact: true }).click();
	await page.getByRole("button", { name: "← Home" }).click();
	await expect(
		page.getByRole("heading", { name: "Check a label" }),
	).toBeVisible();
	await page.goBack();
	await expect(page).toHaveURL(/manifest.webmanifest$/);
});

test("a local barcode handoff has a clean Back destination", async ({
	page,
}) => {
	await page.goto("/#barcode=4006381333931");
	await expect(page.locator("#barcode")).toHaveValue("4006381333931");
	expect(
		await page.evaluate(() => JSON.stringify(history.state)),
	).not.toContain("4006381333931");
	await page.goBack();
	await expect(
		page.getByRole("heading", { name: "Check a label" }),
	).toBeVisible();
	expect(new URL(page.url()).hash).toBe("");
});
