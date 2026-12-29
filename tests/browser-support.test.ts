import { describe, expect, it } from "vitest";
import {
	cleanPageLink,
	evaluateBrowserSupport,
	likelyInAppBrowser,
} from "../src/platform/browser-support";

const full = {
	secureContext: true,
	cameraApi: true,
	worker: true,
	wasm: true,
	canvas: true,
	file: true,
	imageDecode: true,
};

describe("browser capability checks", () => {
	it("keeps all supported flows available", () => {
		expect(evaluateBrowserSupport(full)).toEqual({ camera: true, ocr: true });
	});
	it("allows OCR independently of camera access", () => {
		expect(evaluateBrowserSupport({ ...full, cameraApi: false })).toEqual({
			camera: false,
			ocr: true,
		});
		expect(evaluateBrowserSupport({ ...full, secureContext: false })).toEqual({
			camera: false,
			ocr: true,
		});
	});
	it("handles missing worker, WASM and canvas APIs", () => {
		for (const key of ["worker", "wasm", "canvas"] as const) {
			expect(evaluateBrowserSupport({ ...full, [key]: false })).toEqual({
				camera: false,
				ocr: false,
			});
		}
	});
	it("handles missing file or image decode APIs without blocking live camera", () => {
		for (const key of ["file", "imageDecode"] as const) {
			expect(evaluateBrowserSupport({ ...full, [key]: false })).toEqual({
				camera: true,
				ocr: false,
			});
		}
	});
	it("detects common embedded-browser tokens only as a UX hint", () => {
		expect(
			likelyInAppBrowser("Mozilla/5.0 [FBAN/MessengerForiOS;FBAV/555]"),
		).toBe(true);
		expect(likelyInAppBrowser("Mozilla/5.0 [FB_IAB/FB4A;FBAV/555]")).toBe(true);
		expect(likelyInAppBrowser("Mozilla/5.0 Instagram 123.0")).toBe(true);
		expect(likelyInAppBrowser("Mozilla/5.0 Chrome/140.0 Safari/537.36")).toBe(
			false,
		);
	});
	it("strips tracking parameters, fragments and credentials from the handoff link", () => {
		expect(
			cleanPageLink(
				"https://user:password@example.com/app/?fbclid=tracking#private",
			),
		).toBe("https://example.com/app/");
	});
});
