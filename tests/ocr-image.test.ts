import { describe, expect, it } from "vitest";
import {
	boundedDimensions,
	cropDimensions,
	enhanceOcrPixels,
	FULL_REGION,
	isSupportedImage,
	MAX_IMAGE_BYTES,
	ocrDimensions,
} from "../src/labels/ocr-image";

describe("OCR image limits", () => {
	it("accepts supported, nonempty image files", () => {
		expect(isSupportedImage({ type: "image/png", size: 1024 })).toBe(true);
	});
	it("rejects oversized, empty and unsupported files", () => {
		expect(
			isSupportedImage({ type: "image/jpeg", size: MAX_IMAGE_BYTES + 1 }),
		).toBe(false);
		expect(isSupportedImage({ type: "image/png", size: 0 })).toBe(false);
		expect(isSupportedImage({ type: "image/svg+xml", size: 100 })).toBe(false);
	});
	it("bounds large images without upscaling small ones", () => {
		expect(boundedDimensions(4000, 2000)).toEqual({
			width: 2500,
			height: 1250,
		});
		expect(boundedDimensions(300, 400)).toEqual({ width: 300, height: 400 });
		expect(() => boundedDimensions(0, 400)).toThrow();
	});
});

describe("label region and enhancement", () => {
	it("maps a normalized crop to original pixels before enlarging", () => {
		expect(
			cropDimensions(1000, 2000, {
				left: 0.1,
				top: 0.5,
				right: 0.8,
				bottom: 0.75,
			}),
		).toEqual({ x: 100, y: 1000, width: 700, height: 500 });
		expect(cropDimensions(1000, 2000, FULL_REGION)).toEqual({
			x: 0,
			y: 0,
			width: 1000,
			height: 2000,
		});
		expect(() =>
			cropDimensions(1000, 2000, { left: 0.2, top: 0, right: 0.1, bottom: 1 }),
		).toThrow();
		expect(ocrDimensions(360, 125, true)).toEqual({ width: 1080, height: 375 });
		const big = ocrDimensions(6000, 4000, true);
		expect(big.width * big.height).toBeLessThanOrEqual(6_000_000);
		expect(Math.max(big.width, big.height)).toBeLessThanOrEqual(3600);
	});
	it("stretches contrast without changing image size or opacity", () => {
		const pixels = new Uint8ClampedArray([
			60, 60, 60, 255, 90, 90, 90, 255, 120, 120, 120, 255,
		]);
		enhanceOcrPixels(pixels, 3, 1);
		expect([...pixels]).toEqual([
			0, 0, 0, 255, 128, 128, 128, 255, 255, 255, 255, 255,
		]);
		const uniform = new Uint8ClampedArray([100, 100, 100, 255]);
		enhanceOcrPixels(uniform, 1, 1);
		expect([...uniform]).toEqual([100, 100, 100, 255]);
	});
});
