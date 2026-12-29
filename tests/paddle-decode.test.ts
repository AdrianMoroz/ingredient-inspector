import { describe, expect, it } from "vitest";
import {
	decodeCtc,
	detectDimensions,
	detectRegions,
	MAX_REGIONS,
} from "../src/labels/paddle-decode";

describe("Paddle model outputs", () => {
	it("bounds detection size and preserves 32-pixel alignment", () => {
		expect(detectDimensions(10000, 50)).toEqual({ width: 1920, height: 32 });
		expect(detectDimensions(100, 100)).toEqual({ width: 736, height: 736 });
		expect(() => detectDimensions(0, 3)).toThrow();
	});
	it("collapses repeated CTC indices without losing a real double letter or space", () => {
		const dictionary = ["", "l", "o", " ", "x"];
		const labels = [1, 1, 0, 1, 2, 2, 3, 4];
		const data = Float32Array.from(
			labels.flatMap((classId) =>
				dictionary.map((_, index) => (classId === index ? 1 : 0)),
			),
		);
		expect(decodeCtc(data, labels.length, dictionary.length, dictionary)).toBe(
			"llo x",
		);
		expect(() => decodeCtc(data, labels.length, 2, dictionary)).toThrow();
	});
	it("expands separated horizontal lines and orders left-to-right/top-to-bottom", () => {
		const w = 100,
			h = 70;
		const data = new Float32Array(w * h);
		for (const [left, top, right, bottom] of [
			[35, 5, 85, 11],
			[5, 6, 25, 12],
			[10, 37, 60, 44],
		]) {
			for (let y = top; y < bottom; y++)
				for (let x = left; x < right; x++) data[y * w + x] = 0.9;
		}
		const boxes = detectRegions(data, w, h);
		expect(boxes).toHaveLength(3);
		expect(boxes.map((box) => Math.round(box.x))).toEqual([15, 60, 35]);
		expect(boxes[0].width).toBeGreaterThan(20);
		expect(boxes[0].height).toBeGreaterThan(6);
	});
	it("returns no fabricated regions for empty or low-confidence maps", () => {
		expect(detectRegions(new Float32Array(400).fill(0.3), 20, 20)).toEqual([]);
		expect(() => detectRegions(new Float32Array(9), 10, 10)).toThrow();
	});
	it("fails closed rather than truncating many regions", () => {
		const width = 100,
			height = 100,
			data = new Float32Array(width * height);
		let count = 0;
		for (let y = 0; y < height - 4; y += 6)
			for (let x = 0; x < width - 4; x += 6) {
				for (let dy = 0; dy < 4; dy++)
					for (let dx = 0; dx < 4; dx++) data[(y + dy) * width + x + dx] = 1;
				count++;
			}
		expect(count).toBeGreaterThan(MAX_REGIONS);
		expect(() => detectRegions(data, width, height)).toThrow(/Too many/);
	});
});
