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
	await page.getByRole("button", { name: "Watchlist (0)" }).click();
	await page.getByLabel("Ingredient name").fill("Geraniol");
	await page.getByRole("button", { name: "Add ingredient" }).click();
	await page.reload();
	await page.getByRole("button", { name: "Watchlist (1)" }).click();
	await expect(
		page.getByRole("button", { name: "Remove Geraniol" }),
	).toBeVisible();
	await page.getByRole("button", { name: "Label OCR" }).click();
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
	await page.getByRole("button", { name: "Watchlist (1)" }).click();
	await page.getByRole("button", { name: "Remove Geraniol" }).click();
	await page.reload();
	await expect(
		page.getByRole("button", { name: "Watchlist (0)" }),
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
	await page.getByRole("button", { name: "Watchlist (0)" }).click();
	await expect(
		page.getByText(
			"Browser storage is unavailable. Changes may be lost when you leave.",
		),
	).toBeVisible();
	await page.getByLabel("Ingredient name").fill("Geraniol");
	await page.getByRole("button", { name: "Add ingredient" }).click();
	await page.getByRole("button", { name: "Label OCR" }).click();
	await page.getByLabel("Ingredient text (review and edit)").fill("Geraniol");
	await expect(page.getByText("Matches found: Geraniol")).toBeVisible();
});
