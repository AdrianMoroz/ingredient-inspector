import { prepareZXingModule, readBarcodes } from "zxing-wasm/reader";
import wasmUrl from "zxing-wasm/reader/zxing_reader.wasm?url";
import {
	createNativeDecoder,
	type NativeDetectorConstructor,
} from "./native-barcode";
import { distinctMatches, retailMatch } from "./scan-matches";
import type { DecoderReply, ScanMatch } from "./scanner-protocol";

function reply(message: DecoderReply): void {
	self.postMessage(message);
}

const native = createNativeDecoder(
	(self as unknown as { BarcodeDetector?: NativeDetectorConstructor })
		.BarcodeDetector,
);
const wasmReady = prepareZXingModule({
	overrides: {
		locateFile: (path) => {
			if (path.endsWith(".wasm")) return wasmUrl;
			throw new Error("Unexpected decoder asset");
		},
	},
	fireImmediately: true,
});

const ready = Promise.all([native, wasmReady]);
ready
	.then(([detector]) => reply({ type: "ready", native: detector !== null }))
	.catch(() => reply({ type: "error" }));

self.onmessage = async (event: MessageEvent<ImageData | Blob>) => {
	try {
		const [detector] = await ready;
		// Compare independent decoders; disagreements remain visible rather than
		// silently selecting whichever happened to respond faster.
		const matches: ScanMatch[] = detector
			? await detector.detect(event.data)
			: [];
		const results = await readBarcodes(event.data, {
			formats: ["EAN13", "EAN8", "UPCA", "UPCE"],
			maxNumberOfSymbols: 8,
			tryHarder: true,
			tryRotate: true,
			tryInvert: true,
		});
		for (const result of results) {
			if (!result.isValid) continue;
			const match = retailMatch(result.text, result.format);
			if (match) matches.push(match);
		}
		reply({ type: "result", matches: distinctMatches(matches) });
	} catch {
		reply({ type: "error" });
	}
};
