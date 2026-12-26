import { describe, expect, it } from "vitest";
import {
	boundedDimensions,
	isSupportedImage,
	MAX_IMAGE_BYTES,
} from "../src/ocr-image";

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
