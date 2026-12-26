import { expect, test } from "@playwright/test";

for (const fallback of [false, true]) {
	test(`recognizes an ingredient label locally with ${fallback ? "image element fallback" : "deferred model loading"}`, async ({
		page,
	}) => {
		if (fallback)
			await page.addInitScript(() =>
				Object.defineProperty(window, "createImageBitmap", {
					value: undefined,
				}),
			);
		test.setTimeout(120000);
		const requests: string[] = [];
		page.context().on("request", (request) => requests.push(request.url()));
		await page.goto("/");
		await page.getByRole("button", { name: "Label OCR" }).click();
		expect(
			requests.some(
				(url) => url.includes("/ocr/") || url.includes("ocr.worker"),
			),
		).toBe(false);

		await page.evaluate(async () => {
			const canvas = document.createElement("canvas");
			canvas.width = 1200;
			canvas.height = 320;
			const ctx = canvas.getContext("2d");
			if (!ctx) throw new Error("Missing test canvas");
			ctx.fillStyle = "white";
			ctx.fillRect(0, 0, canvas.width, canvas.height);
			ctx.fillStyle = "black";
			ctx.font = "bold 60px Arial";
			ctx.fillText("Ingredients: Aqua,", 50, 95);
			ctx.fillText("Glycerin, Geraniol.", 50, 180);
			const blob = await new Promise<Blob>((resolve, reject) =>
				canvas.toBlob(
					(value) =>
						value ? resolve(value) : reject(new Error("Missing PNG")),
					"image/png",
				),
			);
			const input = document.querySelector<HTMLInputElement>("#label-image");
			if (!input) throw new Error("Missing file input");
			const transfer = new DataTransfer();
			transfer.items.add(new File([blob], "label.png", { type: "image/png" }));
			input.files = transfer.files;
			input.dispatchEvent(new Event("change", { bubbles: true }));
		});

		const text = page.getByLabel("Ingredient text (review and edit)");
		await expect(text).toHaveValue(/geraniol/i, { timeout: 95000 });
		await expect(
			page.getByText(
				"Text recognised. Review and correct it against the packaging.",
			),
		).toBeVisible();
		await text.fill("Aqua, Glycerin, Geraniol");
		await expect(text).toHaveValue("Aqua, Glycerin, Geraniol");
		expect(requests.some((url) => url.includes("/ocr/worker.min.js"))).toBe(
			true,
		);
		expect(
			requests.some((url) => url.includes("/ocr/lang/eng.traineddata.gz")),
		).toBe(true);
		expect(
			requests.some(
				(url) =>
					url.includes("/ocr/lang/lit.") || url.includes("/ocr/lang/pol."),
			),
		).toBe(false);
		expect(
			requests.filter(
				(url) =>
					!url.startsWith("http://127.0.0.1:4173/") &&
					!url.startsWith("blob:http://127.0.0.1:4173/"),
			),
		).toEqual([]);
	});
}

test("supports manual editing and rejects unsupported image types", async ({
	page,
}) => {
	await page.goto("/");
	await page.getByRole("button", { name: "Label OCR" }).click();
	const text = page.getByLabel("Ingredient text (review and edit)");
	await text.fill("Aqua, Parfum");
	await page.evaluate(() => {
		const input = document.querySelector<HTMLInputElement>("#label-image");
		if (!input) throw new Error("Missing file input");
		const transfer = new DataTransfer();
		transfer.items.add(
			new File(["not an image"], "label.txt", { type: "text/plain" }),
		);
		input.files = transfer.files;
		input.dispatchEvent(new Event("change", { bubbles: true }));
	});
	await expect(
		page.getByText("Choose a JPEG, PNG or WebP image up to 16 MiB."),
	).toBeVisible();
	await expect(text).toHaveValue("Aqua, Parfum");
});
