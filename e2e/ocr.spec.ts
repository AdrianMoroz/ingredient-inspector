import { expect, test } from "@playwright/test";

for (const mode of ["standard", "fallback", "paddle"] as const) {
	const fallback = mode === "fallback";
	const paddle = mode === "paddle";
	test(`recognizes an ingredient label locally with ${paddle ? "experimental PaddleOCR" : fallback ? "image element fallback" : "deferred model loading"}`, async ({
		page,
	}) => {
		if (fallback)
			await page.addInitScript(() =>
				Object.defineProperty(window, "createImageBitmap", {
					value: undefined,
				}),
			);
		test.setTimeout(180000);
		const requests: string[] = [];
		page.context().on("request", (request) => requests.push(request.url()));
		await page.goto("/");
		await page.getByRole("button", { name: "Photograph ingredients" }).click();
		if (paddle) await page.getByLabel("OCR engine").selectOption("paddle");
		expect(
			requests.some(
				(url) =>
					url.includes("/ocr/") ||
					url.includes("ocr.worker") ||
					url.includes("paddle.worker"),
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

		await page
			.getByRole("button", { name: "Read ingredients from photo" })
			.click();
		const text = page.getByLabel("Ingredient text (review and edit)");
		await expect(text).toHaveValue(/geraniol/i, { timeout: 155000 });
		await expect(
			page.getByText(
				"Text recognised. Review and correct it against the packaging.",
			),
		).toBeVisible();
		await text.fill("Aqua, Glycerin, Geraniol");
		await expect(text).toHaveValue("Aqua, Glycerin, Geraniol");
		expect(requests.some((url) => url.includes("/ocr/worker.min.js"))).toBe(
			!paddle,
		);
		if (paddle) {
			expect(requests.some((url) => url.includes("/ocr/paddle/det.onnx"))).toBe(
				true,
			);
			expect(requests.some((url) => url.includes("/ocr/paddle/rec.onnx"))).toBe(
				true,
			);
		}
		expect(
			requests.some((url) => url.includes("/ocr/lang/eng.traineddata")),
		).toBe(!paddle);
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
	await page.getByRole("button", { name: "Photograph ingredients" }).click();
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

test("selects only the ingredients on a dark low-contrast package before OCR", async ({
	page,
}) => {
	test.setTimeout(180000);
	const requests: string[] = [];
	page.context().on("request", (request) => requests.push(request.url()));
	await page.goto("/");
	await page.getByRole("button", { name: "Photograph ingredients" }).click();
	await page.evaluate(async () => {
		const canvas = document.createElement("canvas");
		canvas.width = 1200;
		canvas.height = 900;
		const ctx = canvas.getContext("2d");
		if (!ctx) throw new Error("Missing test canvas");
		ctx.fillStyle = "#ece6db";
		ctx.fillRect(0, 0, 1200, 900);
		ctx.fillStyle = "#173c36";
		ctx.fillRect(200, 40, 800, 800);
		ctx.fillStyle = "#f4f4f4";
		ctx.font = "bold 56px Arial";
		ctx.fillText("UNRELATED INSTRUCTIONS", 210, 150, 760);
		ctx.fillStyle = "#a9b5b0";
		ctx.font = "27px Arial";
		ctx.fillText("INGREDIENTS: Aqua, Glycerin, Parfum.", 260, 570);
		ctx.fillText("Hexyl Cinnamal, Limonene, Geraniol.", 260, 620);
		const blob = await new Promise<Blob>((resolve, reject) =>
			canvas.toBlob(
				(value) => (value ? resolve(value) : reject(new Error("Missing PNG"))),
				"image/png",
			),
		);
		const input = document.querySelector<HTMLInputElement>("#label-image");
		if (!input) throw new Error("Missing file input");
		const transfer = new DataTransfer();
		transfer.items.add(
			new File([blob], "dark-label.png", { type: "image/png" }),
		);
		input.files = transfer.files;
		input.dispatchEvent(new Event("change", { bubbles: true }));
	});
	const preview = page.locator(".crop-preview");
	await expect(preview).toBeVisible();
	await expect
		.poll(async () =>
			page
				.getByAltText("Selected ingredient label")
				.evaluate((image: HTMLImageElement) => image.naturalWidth),
		)
		.toBe(1200);
	const box = await preview.boundingBox();
	if (!box) throw new Error("Missing crop preview");
	await preview.scrollIntoViewIfNeeded();
	const visible = await preview.boundingBox();
	if (!visible) throw new Error("Missing visible preview");
	await page.mouse.move(
		visible.x + visible.width * 0.19,
		visible.y + visible.height * 0.57,
	);
	await page.mouse.down();
	await page.mouse.move(
		visible.x + visible.width * 0.83,
		visible.y + visible.height * 0.74,
		{ steps: 10 },
	);
	await page.mouse.up();
	expect(
		requests.some((url) => url.includes("/ocr/") || url.includes("ocr.worker")),
	).toBe(false);
	await page
		.getByRole("button", { name: "Read ingredients from photo" })
		.click();
	const text = page.getByLabel("Ingredient text (review and edit)");
	await expect(text).toHaveValue(/geraniol/i, { timeout: 155000 });
	await expect(text).not.toHaveValue(/unrelated/i);
	expect(
		requests.filter(
			(url) =>
				!url.startsWith("http://127.0.0.1:4173/") &&
				!url.startsWith("blob:http://127.0.0.1:4173/"),
		),
	).toEqual([]);
});
