import { describe, expect, it } from "vitest";
import { parseBarcodeHandoff } from "../src/barcode/barcode-handoff";

describe("local barcode handoff", () => {
	it("retains leading zeros and validates the check digit", () => {
		expect(parseBarcodeHandoff("#barcode=036000291452")).toBe("036000291452");
	});
	it.each([
		"",
		"#browser-help",
		"#barcode=4006381333932",
		"#barcode=4006381333931&query=x",
		"#barcode=https://example.com",
		"#barcode=%30%33",
	])("rejects malformed or unrelated fragments: %s", (hash) => {
		expect(parseBarcodeHandoff(hash)).toBeNull();
	});
});
