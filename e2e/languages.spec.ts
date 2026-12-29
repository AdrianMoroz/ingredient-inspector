import { expect, test } from "@playwright/test";

for (const [locale, watchlist, add, manual, found, warning, photo, ocr] of [
	[
		"lt",
		"Mano sąrašas",
		"Pridėti medžiagą",
		"Įklijuoti arba įvesti tekstą",
		"Rasta:",
		"Patikrinkite pakuotę",
		"Fotografuoti sudėtį",
		"Etiketės kalba",
	],
	[
		"pl",
		"Moja lista",
		"Dodaj składnik",
		"Wklej lub wpisz tekst",
		"Znaleziono:",
		"Sprawdź opakowanie",
		"Zrób zdjęcie składu",
		"Język etykiety",
	],
] as const) {
	test(`${locale} interface keeps original terms and independent OCR language`, async ({
		page,
	}) => {
		await page.setViewportSize({ width: 320, height: 740 });
		await page.goto("/");
		await page.getByRole("combobox").selectOption(locale);
		await page.reload();
		await expect(page.locator("html")).toHaveAttribute("lang", locale);
		await page.getByRole("button", { name: new RegExp(watchlist) }).click();
		await page.locator("#watch-term").fill("Geraniol");
		await page.getByRole("button", { name: add }).click();
		await page.getByRole("button", { name: manual }).click();
		await page.locator("textarea").fill("Aqua, GERANIOL");
		await expect(page.getByText(`${found} Geraniol`)).toBeVisible();
		await expect(page.locator("mark")).toHaveText("GERANIOL");
		await expect(page.getByText(warning, { exact: true })).toBeVisible();
		await page.getByRole("button", { name: photo }).click();
		await page.getByLabel(ocr).selectOption(locale === "lt" ? "pol" : "lit");
		await expect(page.locator("html")).toHaveAttribute("lang", locale);
		await page.getByRole("button", { name: /←/ }).click();
		await page.getByRole("combobox").selectOption("en");
		await expect(
			page.getByRole("button", { name: "My watchlist (1)" }),
		).toContainText("Geraniol");
	});
}

test.describe("device language", () => {
	test.use({ locale: "lt-LT" });
	test("can switch languages when preferences cannot be saved", async ({
		page,
	}) => {
		await page.addInitScript(() =>
			Object.defineProperty(window, "localStorage", {
				get() {
					throw new Error("blocked");
				},
			}),
		);
		await page.goto("/");
		await expect(
			page.getByRole("heading", { name: "Patikrinkite etiketę" }),
		).toBeVisible();
		await page.getByLabel("Kalba").selectOption("pl");
		await expect(
			page.getByRole("heading", { name: "Sprawdź etykietę" }),
		).toBeVisible();
		await expect(page.getByLabel("Język")).toHaveValue("pl");
	});
});
