import { expect, test } from "@playwright/test";

test("validates barcodes without a product lookup", async ({ page }) => {
	const externalRequests: string[] = [];
	page.on("request", (request) => {
		if (!request.url().startsWith("http://127.0.0.1:4173/"))
			externalRequests.push(request.url());
	});
	await page.goto("/");
	await page.getByRole("button", { name: "Scan a barcode" }).click();
	await page.getByLabel("Retail barcode (GTIN)").fill("4006381333931");
	await page.getByRole("button", { name: "Validate barcode" }).click();
	await expect(page.getByRole("status", { name: "Barcode result" })).toHaveText(
		"Valid GTIN check digit. No product lookup performed.",
	);
	await page.getByLabel("Retail barcode (GTIN)").fill("4006381333932");
	await page.getByRole("button", { name: "Validate barcode" }).click();
	await expect(page.getByRole("status", { name: "Barcode result" })).toHaveText(
		"Invalid GTIN format or check digit.",
	);
	expect(externalRequests).toEqual([]);
});
