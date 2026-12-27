import { prepareZXingModule, readBarcodes } from "zxing-wasm/reader";
import wasmUrl from "zxing-wasm/reader/zxing_reader.wasm?url";
import { isValidRetailBarcode } from "./barcode";
import type { DecoderReply, ScanMatch } from "./scanner-protocol";

function reply(message: DecoderReply): void {
	self.postMessage(message);
}

const ready = prepareZXingModule({
	overrides: {
		locateFile: (path) => {
			if (path.endsWith(".wasm")) return wasmUrl;
			throw new Error("Unexpected decoder asset");
		},
	},
	fireImmediately: true,
});

ready
	.then(() => reply({ type: "ready" }))
	.catch(() => reply({ type: "error" }));

self.onmessage = async (event: MessageEvent<ImageData | Blob>) => {
	try {
		await ready;
		const results = await readBarcodes(event.data, {
			formats: ["EAN13", "EAN8", "UPCA"],
			maxNumberOfSymbols: 2,
			// Prefer accuracy for retail labels (small, rotated or low contrast).
			tryHarder: true,
			tryRotate: true,
			tryInvert: true,
		});
		const matches: ScanMatch[] = [];
		for (const result of results) {
			const { format, text } = result;
			if (
				result.isValid &&
				(format === "EAN13" || format === "EAN8" || format === "UPCA") &&
				isValidRetailBarcode(text, format)
			) {
				matches.push({ code: text, format });
			}
		}
		// Avoid selecting arbitrarily when several products are visible.
		reply({
			type: "result",
			match: matches.length === 1 ? matches[0] : null,
			ambiguous: matches.length > 1,
		});
	} catch {
		reply({ type: "error" });
	}
};
