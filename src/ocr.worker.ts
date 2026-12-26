import { createWorker, OEM, PSM } from "tesseract.js";
import type { OcrReply, OcrRequest } from "./ocr-protocol";

function reply(message: OcrReply) {
	self.postMessage(message);
}

let started = false;
self.onmessage = async (event: MessageEvent<OcrRequest>) => {
	if (started) return;
	started = true;
	const { image, language, assetBase } = event.data;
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
				reply({ type: "progress", stage: status, progress }),
			errorHandler: () => reply({ type: "error" }),
		});
		try {
			await worker.setParameters({ tessedit_pageseg_mode: PSM.AUTO });
			const { data } = await worker.recognize(image);
			reply({ type: "result", text: data.text });
		} finally {
			await worker.terminate();
		}
	} catch {
		reply({ type: "error" });
	}
};
