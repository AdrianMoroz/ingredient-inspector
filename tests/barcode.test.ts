import { describe, expect, it } from "vitest";
import { isValidGtin } from "../src/barcode/barcode";

describe("isValidGtin", () => {
	it.each(["4006381333931", "96385074", "036000291452", "00012345600012"])(
		"accepts valid GTIN %s",
		(code) => {
			expect(isValidGtin(code)).toBe(true);
		},
	);
	it.each([
		"",
		"4006381333932",
		"40063813339a1",
		"123",
		"036000291453",
		" 96385074",
		"１２３４５６７８",
	])("rejects invalid GTIN %s", (code) => {
		expect(isValidGtin(code)).toBe(false);
	});
});
