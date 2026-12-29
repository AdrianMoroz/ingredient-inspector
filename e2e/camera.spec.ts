import { expect, type Page, test } from "@playwright/test";

async function uploadBarcodePhoto(page: Page, png: string, name: string) {
	await page.evaluate(
		({ png, name }) => {
			const input = document.querySelector<HTMLInputElement>(
				"#barcode-photo-file",
			);
			if (!input) throw new Error("Missing barcode photo input");
			const transfer = new DataTransfer();
			const bytes = Uint8Array.from(atob(png), (character) =>
				character.charCodeAt(0),
			);
			transfer.items.add(new File([bytes], name, { type: "image/png" }));
			input.files = transfer.files;
			input.dispatchEvent(new Event("change", { bubbles: true }));
		},
		{ png, name },
	);
}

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
	await page.getByRole("button", { name: "Scan a barcode" }).click();
	expect(
		requests.some(
			(url) => url.includes(".wasm") || url.includes("decoder.worker"),
		),
	).toBe(false);
	await page.getByRole("button", { name: "Start camera" }).click();
	await expect(page.getByRole("status", { name: "Barcode result" })).toHaveText(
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
	await page.getByRole("button", { name: "Scan a barcode" }).click();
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
	await page.getByRole("button", { name: "Scan a barcode" }).click();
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

test("decodes a rotated, low-contrast barcode photo without camera access or external requests", async ({
	page,
}) => {
	test.setTimeout(45000);
	const requests: string[] = [];
	page.context().on("request", (request) => requests.push(request.url()));
	await page.addInitScript(() =>
		Object.defineProperty(navigator, "mediaDevices", { value: undefined }),
	);
	await page.goto("/");
	await page.getByRole("button", { name: "Scan a barcode" }).click();
	await page.getByText("Scan a barcode from a photo", { exact: true }).click();
	// Simulate a rotated printed retail barcode surrounded by other packaging.
	const png = await page.evaluate((pattern) => {
		const canvas = document.createElement("canvas");
		canvas.width = 1200;
		canvas.height = 1600;
		const ctx = canvas.getContext("2d");
		if (!ctx) throw new Error("Missing test canvas");
		ctx.fillStyle = "#e7e1d8";
		ctx.fillRect(0, 0, canvas.width, canvas.height);
		ctx.translate(580, 820);
		ctx.rotate(Math.PI / 2);
		ctx.fillStyle = "#44403d";
		for (let i = 0; i < pattern.length; i++) {
			if (pattern[i] === "1") ctx.fillRect(-142 + i * 3, -95, 3, 190);
		}
		return canvas.toDataURL("image/png").split(",")[1];
	}, bits);
	await uploadBarcodePhoto(page, png, "rotated-barcode.png");
	await expect(page.getByRole("status", { name: "Barcode result" })).toHaveText(
		"Scanned EAN13: 4006381333931. No product lookup performed.",
		{ timeout: 35000 },
	);
	await expect(page.getByLabel("Retail barcode (GTIN)")).toHaveValue(
		"4006381333931",
	);
	await expect(page.getByText("Barcode read from photo.")).toBeVisible();
	expect(requests.some((url) => url.endsWith(".wasm"))).toBe(true);
	expect(
		requests.filter((url) => !url.startsWith("http://127.0.0.1:4173/")),
	).toEqual([]);
});

test("reports a barcode-free photo without guessing or requesting an online lookup", async ({
	page,
}) => {
	test.setTimeout(45000);
	await page.goto("/");
	await page.getByRole("button", { name: "Scan a barcode" }).click();
	await page.getByText("Scan a barcode from a photo", { exact: true }).click();
	const png = await page.evaluate(() => {
		const canvas = document.createElement("canvas");
		canvas.width = 400;
		canvas.height = 300;
		const ctx = canvas.getContext("2d");
		if (!ctx) throw new Error("Missing test canvas");
		ctx.fillStyle = "white";
		ctx.fillRect(0, 0, canvas.width, canvas.height);
		return canvas.toDataURL("image/png").split(",")[1];
	});
	await uploadBarcodePhoto(page, png, "blank.png");
	await expect(
		page.getByText("No barcode detected in the photo.", { exact: false }),
	).toBeVisible({ timeout: 35000 });
	await expect(page.getByLabel("Retail barcode (GTIN)")).toHaveValue("");
	await expect(
		page.getByRole("button", { name: "Start camera" }),
	).toBeEnabled();
});

test("keeps live scanning active and offers a photo fallback after misses", async ({
	page,
}) => {
	test.setTimeout(45000);
	await page.addInitScript(() => {
		Object.defineProperty(navigator.mediaDevices, "getUserMedia", {
			value: async () => {
				const canvas = document.createElement("canvas");
				canvas.width = 1920;
				canvas.height = 1080;
				const ctx = canvas.getContext("2d");
				if (!ctx) throw new Error("Missing test canvas");
				const draw = () => {
					ctx.fillStyle = "#e5e5e5";
					ctx.fillRect(0, 0, canvas.width, canvas.height);
				};
				draw();
				const stream = canvas.captureStream(10);
				const track = stream.getVideoTracks()[0];
				const applied: MediaTrackConstraints[] = [];
				Reflect.set(window, "testConstraints", applied);
				Object.defineProperty(track, "getCapabilities", {
					value: () => ({ focusMode: ["continuous"], torch: true }),
				});
				Object.defineProperty(track, "applyConstraints", {
					value: async (constraints: MediaTrackConstraints) => {
						applied.push(constraints);
					},
				});
				const timer = window.setInterval(() => {
					if (track.readyState === "ended") window.clearInterval(timer);
					else draw();
				}, 100);
				return stream;
			},
		});
	});
	await page.goto("/");
	await page.getByRole("button", { name: "Scan a barcode" }).click();
	await page.getByRole("button", { name: "Start camera" }).click();
	await expect(
		page.getByRole("button", { name: "Turn flashlight on" }),
	).toBeVisible();
	await page.getByRole("button", { name: "Turn flashlight on" }).click();
	await expect(
		page.getByRole("button", { name: "Turn flashlight off" }),
	).toBeVisible();
	expect(
		await page.evaluate(() => Reflect.get(window, "testConstraints")),
	).toEqual([
		{ advanced: [{ focusMode: "continuous" }] },
		{ advanced: [{ torch: true }] },
	]);
	await expect(
		page.getByText("No barcode detected yet.", { exact: false }),
	).toBeVisible({ timeout: 35000 });
	await expect(page.getByRole("button", { name: "Stop camera" })).toBeEnabled();
	await page.getByRole("button", { name: "Stop camera" }).click();
	await expect(
		page.getByRole("button", { name: "Start camera" }),
	).toBeVisible();
	await expect(
		page.getByRole("button", { name: "Turn flashlight off" }),
	).toHaveCount(0);
	await page.getByText("Scan a barcode from a photo", { exact: true }).click();
	await expect(page.getByLabel("Take a barcode photo")).toBeEnabled();
});

for (const different of [false, true]) {
	test(`photo scanner ${different ? "requires explicit selection for different codes" : "deduplicates the same barcode"}`, async ({
		page,
	}) => {
		test.setTimeout(45000);
		await page.goto("/");
		await page.getByRole("button", { name: "Scan a barcode" }).click();
		await page
			.getByText("Scan a barcode from a photo", { exact: true })
			.click();
		const second = different
			? "10100010110100111011001100100110111101001110101010110011011011001000010101110010011101000100101"
			: bits;
		const png = await page.evaluate(
			([first, other]) => {
				const canvas = document.createElement("canvas");
				canvas.width = 1200;
				canvas.height = 500;
				const ctx = canvas.getContext("2d");
				if (!ctx) throw new Error("Missing test canvas");
				ctx.fillStyle = "white";
				ctx.fillRect(0, 0, canvas.width, canvas.height);
				ctx.fillStyle = "black";
				for (const [pattern, x] of [
					[first, 65],
					[other, 665],
				] as const) {
					for (let i = 0; i < pattern.length; i++) {
						if (pattern[i] === "1") ctx.fillRect(x + i * 4, 100, 4, 300);
					}
				}
				return canvas.toDataURL("image/png").split(",")[1];
			},
			[bits, second],
		);
		await uploadBarcodePhoto(page, png, "two-barcodes.png");
		if (different) {
			const choices = page.getByRole("group", {
				name: "Possible barcode values",
			});
			await expect(choices).toBeVisible({ timeout: 35000 });
			await expect(page.getByLabel("Retail barcode (GTIN)")).toHaveValue("");
			await expect(
				choices.getByRole("button", { name: "4006381333931 (EAN13)" }),
			).toBeVisible();
			await choices
				.getByRole("button", { name: "5901234123457 (EAN13)" })
				.click();
			await expect(page.getByLabel("Retail barcode (GTIN)")).toHaveValue(
				"5901234123457",
			);
		} else {
			await expect(page.getByLabel("Retail barcode (GTIN)")).toHaveValue(
				"4006381333931",
				{ timeout: 35000 },
			);
		}
	});
}

test("can switch between exposed rear cameras and releases the previous track", async ({
	page,
}) => {
	test.setTimeout(45000);
	await page.addInitScript(() => {
		const streams: MediaStreamTrack[] = [];
		const requests: MediaStreamConstraints[] = [];
		Reflect.set(window, "testLensTracks", streams);
		Reflect.set(window, "testLensRequests", requests);
		Object.defineProperty(navigator.mediaDevices, "enumerateDevices", {
			value: async () => [
				{ kind: "videoinput", deviceId: "main", label: "Rear camera" },
				{ kind: "videoinput", deviceId: "macro", label: "Macro camera" },
			],
		});
		Object.defineProperty(navigator.mediaDevices, "getUserMedia", {
			value: async (constraints: MediaStreamConstraints) => {
				requests.push(constraints);
				const canvas = document.createElement("canvas");
				canvas.width = 640;
				canvas.height = 360;
				const ctx = canvas.getContext("2d");
				if (!ctx) throw new Error("Missing test canvas");
				const draw = () => ctx.fillRect(0, 0, canvas.width, canvas.height);
				draw();
				const stream = canvas.captureStream(10);
				const track = stream.getVideoTracks()[0];
				streams.push(track);
				const id = requests.length === 1 ? "main" : "macro";
				Object.defineProperty(track, "getSettings", {
					value: () => ({ deviceId: id }),
				});
				const timer = window.setInterval(() => {
					if (track.readyState === "ended") window.clearInterval(timer);
					else draw();
				}, 100);
				return stream;
			},
		});
	});
	await page.goto("/");
	await page.getByRole("button", { name: "Scan a barcode" }).click();
	await page.getByRole("button", { name: "Start camera" }).click();
	const camera = page.getByLabel("Camera", { exact: true });
	await expect(camera).toHaveValue("main", { timeout: 35000 });
	await expect(camera).toBeEnabled({ timeout: 35000 });
	await camera.selectOption("macro");
	await expect(camera).toHaveValue("macro", { timeout: 35000 });
	await expect(camera).toBeEnabled({ timeout: 35000 });
	expect(
		await page.evaluate(
			() =>
				(Reflect.get(window, "testLensTracks") as MediaStreamTrack[])[0]
					.readyState,
		),
	).toBe("ended");
	expect(
		await page.evaluate(
			() =>
				(Reflect.get(window, "testLensRequests") as MediaStreamConstraints[])[1]
					.video,
		),
	).toMatchObject({ deviceId: { exact: "macro" } });
	await page.getByRole("button", { name: "Stop camera" }).click();
});
