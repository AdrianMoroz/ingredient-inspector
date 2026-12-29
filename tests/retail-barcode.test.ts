import { describe, expect, it } from "vitest";
import { isValidRetailBarcode } from "../src/barcode/barcode";

describe("retail scanner validation", () => {
	it.each([
		["4006381333931", "EAN13"],
		["96385074", "EAN8"],
		["036000291452", "UPCA"],
	])("accepts %s as %s", (code, format) => {
		expect(isValidRetailBarcode(code, format)).toBe(true);
	});
	it.each([
		["96385074", "UPCE"],
		["4006381333931", "QRCode"],
		["036000291452", "EAN13"],
		["4006381333932", "EAN13"],
	])("rejects %s as %s", (code, format) => {
		expect(isValidRetailBarcode(code, format)).toBe(false);
	});
});
