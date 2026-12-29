import { expect, test } from "@playwright/test";

test("production uses restrictive headers, canonical routing and no online lookup", async ({
	page,
	request,
}) => {
	const response = await page.goto("/");
	const headers = response?.headers() ?? {};
	expect(headers["content-security-policy"]).toContain("connect-src 'self';");
	expect(headers["content-security-policy"]).not.toContain("'unsafe-eval'");
	expect(headers["content-security-policy"]).toContain("'wasm-unsafe-eval'");
	expect(headers["x-content-type-options"]).toBe("nosniff");
	expect(headers["x-frame-options"]).toBe("DENY");
	expect(headers["referrer-policy"]).toBe("no-referrer");
	expect(headers["permissions-policy"]).toContain("camera=(self)");
	expect(headers["x-robots-tag"]).toContain("noindex");
	expect(headers["cache-control"]).toBe("no-cache");
	expect(headers["set-cookie"]).toBeUndefined();
	await expect(
		page.getByText("Online lookup is not enabled yet."),
	).toBeVisible();
	await expect(page.getByText("Basic offline access ready.")).toBeVisible({
		timeout: 20000,
	});
	const redirect = await request.get("/index.html", { maxRedirects: 0 });
	expect(redirect.status()).toBe(307);
	expect(new URL(redirect.headers().location, page.url()).pathname).toBe("/");
	const worker = await request.get("/sw.js");
	expect(worker.headers()["cache-control"]).toBe("no-cache");
	const metadata = await request.get("/version.json");
	expect(metadata.headers()["cache-control"]).toBe("no-store");
	const { version } = await metadata.json();
	expect(version).toMatch(/^[a-f0-9]{24}$/);
	expect(
		await page.locator('meta[name="app-build"]').getAttribute("content"),
	).toBe(version);
	await expect(page.getByText("Up to date at last check.")).toBeVisible();
	const model = await request.get("/ocr/lang/eng.traineddata");
	expect(model.headers()["content-type"]).toBe("application/octet-stream");
	expect(model.headers()["cache-control"]).toBe("no-cache");
	expect(Array.from((await model.body()).subarray(0, 2))).toEqual([31, 139]);
	const script = await page.locator("script[type=module]").getAttribute("src");
	if (!script) throw new Error("Missing fingerprinted entry script");
	expect((await request.get(script)).headers()["cache-control"]).toBe(
		"public, max-age=31536000, immutable",
	);
	expect((await request.get("/ocr/lang/missing.traineddata")).status()).toBe(
		404,
	);
});

test("production accepts a barcode handoff without querying a provider", async ({
	page,
}) => {
	const requests: string[] = [];
	page.on("request", (request) => requests.push(request.url()));
	await page.goto("/#barcode=4006381333931");
	await expect(page.getByLabel("Retail barcode (GTIN)")).toHaveValue(
		"4006381333931",
	);
	await expect(
		page.getByRole("link", { name: "Open Beauty Facts", exact: true }),
	).toHaveAttribute(
		"href",
		"https://world.openbeautyfacts.org/product/4006381333931",
	);
	expect(
		requests.filter(
			(url) =>
				url.includes("world.openbeautyfacts.org") ||
				url.includes("world.openfoodfacts.org"),
		),
	).toEqual([]);
});

test("shows possible OCR errors separately without changing label text", async ({
	page,
}) => {
	await page.addInitScript(() => {
		localStorage.setItem("ingredient-inspector.language", "en");
		localStorage.setItem(
			"ingredient-inspector.watchlist.v1",
			JSON.stringify({ version: 1, terms: ["Geraniol", "Linalool"] }),
		);
	});
	await page.goto("/");
	await page.getByRole("button", { name: "Paste or type text" }).click();
	const label = page.getByLabel("Ingredient text (review and edit)");
	await label.fill("Aqua, Geraniol, Linaloal, Glycern");
	await expect(page.getByRole("heading", { name: "1 match" })).toBeVisible();
	await expect(page.getByText("Possible matches — verify")).toBeVisible();
	await expect(
		page.getByText("Watchlist: Linalool · Similar text: Linaloal"),
	).toBeVisible();
	await expect(page.locator("mark")).toHaveText("Geraniol");
	await expect(label).toHaveValue("Aqua, Geraniol, Linaloal, Glycern");
	await label.fill("Linaloal");
	await expect(
		page.getByText("No exact watchlist matches detected."),
	).toBeVisible();
	await expect(page.getByText("Possible matches — verify")).toBeVisible();
	await label.fill("Linalool");
	await expect(page.getByText("Possible matches — verify")).toHaveCount(0);
	await expect(page.locator("mark")).toHaveText("Linalool");
});
