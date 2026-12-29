import { expandUpce, isValidRetailBarcode } from "./barcode";
import type { RetailFormat, ScanMatch } from "./scanner-protocol";

export function retailMatch(code: string, format: string): ScanMatch | null {
	if (format === "UPCE") {
		const expanded = expandUpce(code);
		return expanded ? { code: expanded, format: "UPCA" } : null;
	}
	if (
		(format === "EAN13" || format === "EAN8" || format === "UPCA") &&
		isValidRetailBarcode(code, format)
	) {
		return { code, format };
	}
	return null;
}

/** One product may be returned multiple times or as equivalent UPC-A/EAN-13. */
export function distinctMatches(matches: readonly ScanMatch[]): ScanMatch[] {
	const unique = new Map<string, ScanMatch>();
	for (const match of matches) {
		const valid = retailMatch(match.code, match.format);
		if (!valid) continue;
		const key = valid.code.padStart(14, "0");
		const previous = unique.get(key);
		// Prefer the longer printed representation when both are reported.
		if (!previous || valid.code.length > previous.code.length) {
			unique.set(key, valid);
		}
	}
	return Array.from(unique.values());
}

export function nativeRetailMatch(
	code: string,
	format: string,
): ScanMatch | null {
	if (format === "upc_e") return retailMatch(code, "UPCE");
	const mapping: Record<string, RetailFormat> = {
		ean_13: "EAN13",
		ean_8: "EAN8",
		upc_a: "UPCA",
	};
	if (!Object.hasOwn(mapping, format)) return null;
	return retailMatch(code, mapping[format]);
}
