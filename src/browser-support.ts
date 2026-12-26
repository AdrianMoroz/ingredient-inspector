export type BrowserFeatures = {
	secureContext: boolean;
	cameraApi: boolean;
	worker: boolean;
	wasm: boolean;
	canvas: boolean;
	file: boolean;
	imageDecode: boolean;
};

export function evaluateBrowserSupport(features: BrowserFeatures) {
	const processing = features.worker && features.wasm && features.canvas;
	return {
		camera: features.secureContext && features.cameraApi && processing,
		ocr: processing && features.file && features.imageDecode,
	};
}

export function browserSupport() {
	return evaluateBrowserSupport({
		secureContext: window.isSecureContext,
		cameraApi: typeof navigator.mediaDevices?.getUserMedia === "function",
		worker: typeof Worker === "function",
		wasm: typeof WebAssembly === "object",
		canvas:
			typeof HTMLCanvasElement !== "undefined" &&
			typeof HTMLCanvasElement.prototype.getContext === "function" &&
			typeof HTMLCanvasElement.prototype.toBlob === "function",
		file: typeof File === "function" && typeof Blob === "function",
		imageDecode:
			typeof createImageBitmap === "function" ||
			(typeof Image === "function" &&
				typeof URL.createObjectURL === "function"),
	});
}

// Best-effort UI hint only. Never use user-agent detection to disable a feature.
export function likelyInAppBrowser(userAgent: string): boolean {
	return /\b(?:FBAN|FBAV|FB_IAB|FB4A|FB_IOS|Messenger|Instagram)\b/i.test(
		userAgent,
	);
}

/** Do not carry tracking parameters, fragments or credentials to another browser. */
export function cleanPageLink(href: string): string {
	const url = new URL(href);
	return url.origin + url.pathname;
}
