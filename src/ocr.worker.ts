import { createWorker, OEM, PSM } from "tesseract.js";
import type { OcrReply, OcrRequest } from "./ocr-protocol";

function reply(message: OcrReply) {
	self.postMessage(message);
}

let started = false;
self.onmessage = async (event: MessageEvent<OcrRequest>) => {
	if (started) return;
	started = true;
	const { original, enhanced, cropped, language, assetBase } = event.data;
	let pass = 1;
	try {
		const base = new URL(assetBase);
		if (base.origin !== self.location.origin)
			throw new Error("Unexpected OCR origin");

		const worker = await createWorker(language, OEM.LSTM_ONLY, {
			workerPath: new URL("worker.min.js", base).href,
			corePath: new URL("core/", base).href,
			langPath: new URL("lang/", base).href,
			workerBlobURL: false,
			// The prepared .traineddata payload still contains gzip bytes; Tesseract
			// detects gzip by magic bytes, independently of this URL suffix option.
			gzip: false,
			// The service worker caches static model files; avoid an additional IndexedDB copy.
			cacheMethod: "none",
			logger: ({ status, progress }) =>
				reply({ type: "progress", stage: status, progress, pass }),
			errorHandler: () => {
				if (pass === 1) reply({ type: "error" });
			},
		});
		try {
			await worker.setParameters({
				tessedit_pageseg_mode: cropped ? PSM.SINGLE_BLOCK : PSM.AUTO,
			});
			const { data } = await worker.recognize(enhanced);
			pass = 2;
			let alternate = "";
			try {
				// Complementary unenhanced reading, without merging or rewriting
				// conflicting evidence. Both use the same local language model.
				const result = await worker.recognize(original);
				alternate = result.data.text;
			} catch {
				// The enhanced reading is still useful if the second pass fails.
			}
			reply({
				type: "result",
				text: data.text.trim() ? data.text : alternate,
				alternate,
			});
		} finally {
			await worker.terminate();
		}
	} catch {
		reply({ type: "error" });
	}
};
