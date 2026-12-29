import { expect, type Page, test } from "@playwright/test";
import { startReleaseFixture } from "./release-fixture.mjs";

async function openReady(page: Page) {
	await page.goto("/");
	await expect(page.getByText("Basic offline access ready.")).toBeVisible({
		timeout: 20000,
	});
}

async function cachedPaths(page: Page) {
	return page.evaluate(async () => {
		const keys = await caches.keys();
		const requests = await Promise.all(
			keys.map(async (key) => (await caches.open(key)).keys()),
		);
		return requests.flat().map((request) => new URL(request.url).pathname);
	});
}

test("prepares a small app shell and preserves the local watchlist offline", async ({
	page,
	context,
}) => {
	await openReady(page);
	const paths = await cachedPaths(page);
	expect(paths).toContain("/");
	expect(paths).not.toContain("/index.html");
	expect(
		paths.some(
			(path) =>
				path.includes("/ocr/") ||
				path.includes(".wasm") ||
				path.includes("decoder.worker") ||
				path.includes("ocr.worker") ||
				path.includes("paddle.worker"),
		),
	).toBe(false);
	await page.getByRole("button", { name: "My watchlist (0)" }).click();
	await page.getByLabel("Ingredient name").fill("Geraniol");
	await page.getByRole("button", { name: "Add ingredient" }).click();
	await context.setOffline(true);
	await page.reload();
	await expect
		.poll(() =>
			page
				.locator("header img")
				.evaluate((img: HTMLImageElement) => img.naturalWidth),
		)
		.toBeGreaterThan(0);
	await expect(
		page.getByText("You are offline. Online product lookup is unavailable."),
	).toBeVisible();
	await page.getByRole("button", { name: "My watchlist (1)" }).click();
	await expect(
		page.getByRole("button", { name: "Remove Geraniol" }),
	).toBeVisible();
	await page.getByRole("button", { name: "Photograph ingredients" }).click();
	await page
		.getByLabel("Ingredient text (review and edit)")
		.fill("Aqua, Geraniol");
	await expect(page.getByText("Matches found: Geraniol")).toBeVisible();
});

async function recognize(
	page: Page,
	engine: "tesseract" | "paddle" = "tesseract",
) {
	await page.getByRole("button", { name: "Photograph ingredients" }).click();
	await page.getByLabel("OCR engine").selectOption(engine);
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
				(value) => (value ? resolve(value) : reject(new Error("Missing PNG"))),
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
	await expect(
		page.getByLabel("Ingredient text (review and edit)"),
	).toHaveValue(/geraniol/i, { timeout: 155000 });
}

test("recognizes a label offline after downloading the English OCR files", async ({
	page,
	context,
}) => {
	test.setTimeout(360000);
	await openReady(page);
	await recognize(page);
	const paths = await cachedPaths(page);
	expect(paths).toContain("/ocr/lang/eng.traineddata");
	// The verified asset must retain its internal gzip header; it must not
	// have been transparently decoded by HTTP Content-Encoding.
	const signature = await page.evaluate(async () => {
		const response = await caches.match("/ocr/lang/eng.traineddata");
		if (!response) throw new Error("Missing cached model");
		return Array.from(new Uint8Array(await response.arrayBuffer()).slice(0, 2));
	});
	expect(signature).toEqual([31, 139]);
	expect(paths).toContain("/ocr/worker.min.js");
	expect(
		paths.some(
			(path) =>
				path.includes("/ocr/lang/lit.") || path.includes("/ocr/lang/pol."),
		),
	).toBe(false);
	await context.setOffline(true);
	await page.reload();
	await recognize(page);
});

test("runs experimental Paddle OCR offline after a same-origin first use", async ({
	page,
	context,
}) => {
	test.setTimeout(360000);
	const requests: string[] = [];
	context.on("request", (request) => requests.push(request.url()));
	await openReady(page);
	await recognize(page, "paddle");
	const paths = await cachedPaths(page);
	expect(paths).toContain("/ocr/paddle/det.onnx");
	expect(paths).toContain("/ocr/paddle/rec.onnx");
	expect(paths).toContain("/ocr/paddle/dictionary.json");
	expect(paths.some((path) => path.includes("paddle.worker"))).toBe(true);
	expect(
		paths.some((path) => path.endsWith(".wasm") && path.includes("ort-wasm")),
	).toBe(true);
	expect(paths.some((path) => path.includes("/ocr/lang/"))).toBe(false);
	const origin = new URL(page.url()).origin;
	expect(
		requests.filter(
			(url) =>
				!url.startsWith(`${origin}/`) && !url.startsWith(`blob:${origin}/`),
		),
	).toEqual([]);
	await context.setOffline(true);
	await page.reload();
	await recognize(page, "paddle");
});

const bits =
	"10100011010100111010111101111010001001011001101010100001010000101000010111010010000101100110101";

test("scans locally offline after downloading the barcode engine", async ({
	page,
	context,
}) => {
	test.setTimeout(100000);
	await page.addInitScript((pattern) => {
		Object.defineProperty(navigator.mediaDevices, "getUserMedia", {
			value: async () => {
				const canvas = document.createElement("canvas");
				canvas.width = 640;
				canvas.height = 360;
				const ctx = canvas.getContext("2d");
				if (!ctx) throw new Error("Missing test canvas");
				const draw = () => {
					ctx.fillStyle = "white";
					ctx.fillRect(0, 0, canvas.width, canvas.height);
					ctx.fillStyle = "black";
					for (let i = 0; i < pattern.length; i++) {
						if (pattern[i] === "1") ctx.fillRect(80 + i * 5, 65, 5, 230);
					}
				};
				draw();
				const stream = canvas.captureStream(10);
				const track = stream.getVideoTracks()[0];
				Reflect.set(window, "testCameraTrack", track);
				const timer = window.setInterval(() => {
					if (track.readyState === "ended") window.clearInterval(timer);
					else draw();
				}, 100);
				return stream;
			},
		});
	}, bits);
	await openReady(page);
	const scan = async () => {
		await page.getByRole("button", { name: "Scan a barcode" }).click();
		await page.getByRole("button", { name: "Start camera" }).click();
		await expect(
			page.getByText(
				"Scanned EAN13: 4006381333931. No product lookup performed.",
			),
		).toBeVisible({ timeout: 35000 });
		await expect(page.getByLabel("Retail barcode (GTIN)")).toHaveValue(
			"4006381333931",
		);
	};
	await scan();
	expect((await cachedPaths(page)).some((path) => path.endsWith(".wasm"))).toBe(
		true,
	);
	await context.setOffline(true);
	await page.reload();
	await scan();
});

test("checks live release metadata, protects other tabs and activates a prepared update", async ({
	page,
	context,
}, testInfo) => {
	test.setTimeout(60000);
	const { url, original, next, deploy, close } = await startReleaseFixture(
		testInfo.project.name === "production" ? "dist" : "dist-e2e",
	);
	try {
		await page.goto(url);
		await expect(page.getByText("Basic offline access ready.")).toBeVisible({
			timeout: 20000,
		});
		await expect(page.getByText("Up to date at last check.")).toBeVisible();
		await page.getByRole("button", { name: "My watchlist (0)" }).click();
		await page.getByLabel("Ingredient name").fill("Geraniol");
		await page.getByRole("button", { name: "Add ingredient" }).click();
		const second = await context.newPage();
		await second.goto(url);
		await expect(second.getByText("Basic offline access ready.")).toBeVisible();
		deploy();
		await page.getByRole("button", { name: "Check for updates" }).click();
		await expect(
			page.getByText(`New build available: ${next.version.slice(0, 12)}.`),
		).toBeVisible();
		const update = page.getByRole("button", { name: "Update now" });
		await expect(update).toBeVisible({ timeout: 20000 });
		expect(
			await page.locator('meta[name="app-build"]').getAttribute("content"),
		).toBe(original.version);
		await update.click();
		await expect(
			page.getByText(
				"Close other Ingredient Inspector tabs or windows, then try again.",
			),
		).toBeVisible();
		await second.close();
		await update.click();
		await expect(page.locator('meta[name="app-build"]')).toHaveAttribute(
			"content",
			next.version,
			{ timeout: 20000 },
		);
		await expect(page.getByText("Up to date at last check.")).toBeVisible();
		await page.getByRole("button", { name: "My watchlist (1)" }).click();
		await expect(
			page.getByRole("button", { name: "Remove Geraniol" }),
		).toBeVisible();
		await context.setOffline(true);
		await expect(
			page.getByText("Latest version could not be verified."),
		).toBeVisible();
		await context.setOffline(false);
		await expect(page.getByText("Up to date at last check.")).toBeVisible();
		expect(await cachedPaths(page)).not.toContain("/version.json");
	} finally {
		await context.setOffline(false);
		await close();
	}
});
