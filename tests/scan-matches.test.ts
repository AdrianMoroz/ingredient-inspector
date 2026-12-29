import { describe, expect, it } from "vitest";
import {
	distinctMatches,
	nativeRetailMatch,
	retailMatch,
} from "../src/barcode/scan-matches";

describe("retail barcode candidates", () => {
	it("expands UPC-E before checking and deduplicating the GTIN", () => {
		expect(retailMatch("04252614", "UPCE")).toEqual({
			code: "042100005264",
			format: "UPCA",
		});
		expect(nativeRetailMatch("04252615", "upc_e")).toBeNull();
		expect(
			distinctMatches([
				{ code: "042100005264", format: "UPCA" },
				{ code: "0042100005264", format: "EAN13" },
			]),
		).toHaveLength(1);
	});
	it("does not mistake repeated readings of one code for multiple products", () => {
		const match = { code: "4006381333931", format: "EAN13" } as const;
		expect(distinctMatches([match, match, match])).toEqual([match]);
	});
	it("recognizes equivalent EAN-13 and UPC-A as one GTIN", () => {
		expect(
			distinctMatches([
				{ code: "036000291452", format: "UPCA" },
				{ code: "0036000291452", format: "EAN13" },
			]),
		).toEqual([{ code: "0036000291452", format: "EAN13" }]);
	});
	it("retains different valid values without choosing between them", () => {
		expect(
			distinctMatches([
				{ code: "4006381333931", format: "EAN13" },
				{ code: "5901234123457", format: "EAN13" },
			]),
		).toHaveLength(2);
	});
	it("rejects unknown symbologies and bad check digits from either decoder", () => {
		expect(retailMatch("4006381333932", "EAN13")).toBeNull();
		expect(nativeRetailMatch("4006381333932", "ean_13")).toBeNull();
		expect(nativeRetailMatch("4006381333931", "qr_code")).toBeNull();
		expect(nativeRetailMatch("4006381333931", "__proto__")).toBeNull();
		expect(nativeRetailMatch("4006381333931", "ean_13")).toEqual({
			code: "4006381333931",
			format: "EAN13",
		});
	});
});
