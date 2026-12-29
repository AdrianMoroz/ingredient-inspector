import { expect, test } from "@playwright/test";

test("embedded browser hint does not disable features and shares a clean link", async ({
	page,
}) => {
	await page.addInitScript(() => {
		Object.defineProperty(navigator, "userAgent", {
			value: "Mozilla/5.0 [FBAN/MessengerForiOS;FBAV/555]",
		});
		Object.defineProperty(navigator, "clipboard", {
			value: {
				writeText: async () => {
					throw new DOMException("Denied", "NotAllowedError");
				},
			},
		});
	});
	await page.goto("/?fbclid=tracking#private");
	await page.getByRole("button", { name: "Scan a barcode" }).click();
	await expect(
		page.getByText("You may be viewing this page inside another app.", {
			exact: false,
		}),
	).toBeVisible();
	await expect(
		page.getByRole("button", { name: "Start camera" }),
	).toBeEnabled();
	await expect(page.getByLabel("Page link")).toHaveValue(
		"http://127.0.0.1:4173/",
	);
	await page.getByRole("button", { name: "Copy page link" }).click();
	await expect(
		page.getByText("Copy the address manually from the field below."),
	).toBeVisible();
});

test("missing camera API leaves manual barcode entry and OCR enabled", async ({
	page,
}) => {
	await page.addInitScript(() =>
		Object.defineProperty(navigator, "mediaDevices", { value: undefined }),
	);
	await page.goto("/");
	await page.getByRole("button", { name: "Scan a barcode" }).click();
	await expect(
		page.getByRole("button", { name: "Start camera" }),
	).toBeDisabled();
	await expect(
		page.getByText("Live scanning is unavailable in this browser.", {
			exact: false,
		}),
	).toBeVisible();
	await page.getByLabel("Retail barcode (GTIN)").fill("4006381333931");
	await page.getByRole("button", { name: "Validate barcode" }).click();
	await expect(
		page.getByRole("status", { name: "Barcode result" }),
	).toContainText("Valid GTIN");
	await page.getByRole("button", { name: "Photograph ingredients" }).click();
	await expect(page.getByLabel("Choose a label image")).toBeEnabled();
});

test("missing worker support leaves text inspection available with no asset downloads", async ({
	page,
}) => {
	const requests: string[] = [];
	page.context().on("request", (request) => requests.push(request.url()));
	await page.addInitScript(() =>
		Object.defineProperty(window, "Worker", { value: undefined }),
	);
	await page.goto("/");
	await page.getByRole("button", { name: "Scan a barcode" }).click();
	await expect(
		page.getByRole("button", { name: "Start camera" }),
	).toBeDisabled();
	await page.getByRole("button", { name: "My watchlist (0)" }).click();
	await page.getByLabel("Ingredient name").fill("Geraniol");
	await page.getByRole("button", { name: "Add ingredient" }).click();
	await page.getByRole("button", { name: "Photograph ingredients" }).click();
	await expect(page.getByLabel("Choose a label image")).toBeDisabled();
	await expect(
		page.getByText("Photo recognition is unavailable in this browser.", {
			exact: false,
		}),
	).toBeVisible();
	await page
		.getByLabel("Ingredient text (review and edit)")
		.fill("Aqua, Geraniol");
	await expect(page.getByText("Matches found: Geraniol")).toBeVisible();
	expect(
		requests.some(
			(url) =>
				url.includes("/ocr/") ||
				url.includes("ocr.worker") ||
				url.includes("decoder.worker") ||
				url.includes(".wasm"),
		),
	).toBe(false);
});

test("shows handoff help after real permission failure even without a Messenger hint", async ({
	page,
}) => {
	await page.addInitScript(() =>
		Object.defineProperty(navigator.mediaDevices, "getUserMedia", {
			value: () =>
				Promise.reject(new DOMException("Denied", "NotAllowedError")),
		}),
	);
	await page.goto("/");
	await page.getByRole("button", { name: "Scan a barcode" }).click();
	await expect(page.getByLabel("Page link")).not.toBeVisible();
	await page.getByRole("button", { name: "Start camera" }).click();
	await expect(
		page.getByText("Camera permission denied. Use manual barcode entry."),
	).toBeVisible();
	await expect(page.getByLabel("Page link")).toBeVisible();
});
