import { expect, test } from "@playwright/test";

// EAN-13 4006381333931, one bit per barcode module.
const bits =
	"10100011010100111010111101111010001001011001101010100001010000101000010111010010000101100110101";

test("decodes a synthetic camera barcode, releases its track and stays same-origin", async ({
	page,
}) => {
	test.setTimeout(45000);
	const requests: string[] = [];
	page.context().on("request", (request) => {
		requests.push(request.url());
	});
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
	await page.goto("/");
	expect(
		requests.some(
			(url) => url.includes(".wasm") || url.includes("decoder.worker"),
		),
	).toBe(false);
	await page.getByRole("button", { name: "Start camera" }).click();
	await expect(page.getByRole("status")).toHaveText(
		"Scanned EAN13: 4006381333931. No product lookup performed.",
		{ timeout: 35000 },
	);
	await expect(page.getByLabel("Retail barcode (GTIN)")).toHaveValue(
		"4006381333931",
	);
	await expect(
		page.getByRole("button", { name: "Start camera" }),
	).toBeVisible();
	expect(
		await page.evaluate(
			() =>
				(Reflect.get(window, "testCameraTrack") as MediaStreamTrack).readyState,
		),
	).toBe("ended");
	expect(requests.some((url) => url.endsWith(".wasm"))).toBe(true);
	expect(
		requests.filter((url) => !url.startsWith("http://127.0.0.1:4173/")),
	).toEqual([]);
});

test("handles permission denial and leaves manual entry available", async ({
	page,
}) => {
	await page.addInitScript(() => {
		Object.defineProperty(navigator.mediaDevices, "getUserMedia", {
			value: () =>
				Promise.reject(new DOMException("Denied", "NotAllowedError")),
		});
	});
	await page.goto("/");
	await page.getByRole("button", { name: "Start camera" }).click();
	await expect(
		page.getByText("Camera permission denied. Use manual barcode entry."),
	).toBeVisible();
	await expect(
		page.getByRole("button", { name: "Validate barcode" }),
	).toBeEnabled();
});

test("stops a late-arriving camera stream after cancellation", async ({
	page,
}) => {
	await page.addInitScript(() => {
		Object.defineProperty(navigator.mediaDevices, "getUserMedia", {
			value: () =>
				new Promise<MediaStream>((resolve) => {
					Reflect.set(window, "resolveCamera", () => {
						const canvas = document.createElement("canvas");
						canvas.width = 640;
						canvas.height = 360;
						const stream = canvas.captureStream(10);
						Reflect.set(window, "testCameraTrack", stream.getVideoTracks()[0]);
						resolve(stream);
					});
				}),
		});
	});
	await page.goto("/");
	await page.getByRole("button", { name: "Start camera" }).click();
	await page.getByRole("button", { name: "Stop camera" }).click();
	await page.evaluate(() => Reflect.get(window, "resolveCamera")());
	await expect
		.poll(() =>
			page.evaluate(
				() =>
					(Reflect.get(window, "testCameraTrack") as MediaStreamTrack)
						.readyState,
			),
		)
		.toBe("ended");
	await expect(
		page.getByRole("button", { name: "Start camera" }),
	).toBeVisible();
});
