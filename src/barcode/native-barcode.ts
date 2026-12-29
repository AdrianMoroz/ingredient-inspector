import { nativeRetailMatch } from "./scan-matches";
import type { ScanMatch } from "./scanner-protocol";

type NativeBarcode = { rawValue: string; format: string };
type NativeDecoder = {
	detect(image: ImageData | Blob): Promise<NativeBarcode[]>;
};
export type NativeDetectorConstructor = {
	new (options: { formats: string[] }): NativeDecoder;
	getSupportedFormats(): Promise<string[]>;
};

// A browser-provided decoder may exist but fail, be unsupported on this
// device, or hang. Disable it for this session and continue with ZXing.
async function withTimeout<T>(
	promise: Promise<T>,
	timeoutMs: number,
): Promise<T> {
	let timer: ReturnType<typeof setTimeout> | undefined;
	try {
		return await Promise.race([
			promise,
			new Promise<never>((_, reject) => {
				timer = setTimeout(
					() => reject(new Error("Native decoder timed out")),
					timeoutMs,
				);
			}),
		]);
	} finally {
		if (timer !== undefined) clearTimeout(timer);
	}
}

export async function createNativeDecoder(
	ctor: NativeDetectorConstructor | undefined,
	timeoutMs = 1800,
): Promise<{
	detect: (image: ImageData | Blob) => Promise<ScanMatch[]>;
} | null> {
	if (typeof ctor !== "function") return null;
	try {
		const available = await withTimeout(ctor.getSupportedFormats(), timeoutMs);
		const formats = ["ean_13", "ean_8", "upc_a", "upc_e"].filter((format) =>
			available.includes(format),
		);
		if (!formats.length) return null;
		let decoder: NativeDecoder | null = new ctor({ formats });
		return {
			async detect(image) {
				if (!decoder) return [];
				try {
					const results = await withTimeout(decoder.detect(image), timeoutMs);
					return results.flatMap(({ rawValue, format }) => {
						const match = nativeRetailMatch(rawValue, format);
						return match ? [match] : [];
					});
				} catch {
					decoder = null;
					return [];
				}
			},
		};
	} catch {
		return null;
	}
}
