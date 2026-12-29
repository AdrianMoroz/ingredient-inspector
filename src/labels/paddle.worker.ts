import { env, InferenceSession, Tensor } from "onnxruntime-web/wasm";
import type { OcrReply, OcrRequest } from "./ocr-protocol";
import {
	decodeCtc,
	detectDimensions,
	detectRegions,
	type TextRegion,
} from "./paddle-decode";

const reply = (message: OcrReply) => self.postMessage(message);
function progress(pass: number, value: number, stage = "recognizing text") {
	reply({ type: "progress", stage, progress: value, pass });
}

function context(width: number, height: number) {
	const canvas = new OffscreenCanvas(width, height);
	const ctx = canvas.getContext("2d", { willReadFrequently: true });
	if (!ctx) throw new Error("Offscreen canvas unavailable");
	ctx.imageSmoothingQuality = "high";
	return ctx;
}

// ONNX models were trained on BGR pixels (not the canvas's RGBA order).
function tensorPixels(pixels: ImageData, targetWidth: number, det: boolean) {
	const { width, height, data } = pixels;
	const plane = targetWidth * height;
	const result = new Float32Array(3 * plane);
	const mean = det ? [0.485, 0.456, 0.406] : [0.5, 0.5, 0.5];
	const std = det ? [0.229, 0.224, 0.225] : [0.5, 0.5, 0.5];
	for (let c = 0; c < 3; c++) {
		for (let y = 0; y < height; y++) {
			for (let x = 0; x < width; x++) {
				result[c * plane + y * targetWidth + x] =
					(data[(y * width + x) * 4 + 2 - c] / 255 - mean[c]) / std[c];
			}
		}
	}
	return new Tensor("float32", result, [1, 3, height, targetWidth]);
}

async function infer(session: InferenceSession, input: Tensor) {
	try {
		const outputs = await session.run({ [session.inputNames[0]]: input });
		return outputs[session.outputNames[0]];
	} finally {
		input.dispose();
	}
}

function recognitionInput(
	image: ImageBitmap,
	box: TextRegion,
	detWidth: number,
	detHeight: number,
) {
	const height = 48;
	const width = Math.min(
		3200,
		Math.max(1, Math.ceil((height * box.width) / box.height)),
	);
	const ctx = context(width, height);
	ctx.fillStyle = "white";
	ctx.fillRect(0, 0, width, height);
	const sx = detWidth / image.width,
		sy = detHeight / image.height;
	const u = width / box.width,
		v = height / box.height;
	ctx.setTransform(
		u * box.cos * sx,
		-v * box.sin * sx,
		u * box.sin * sy,
		v * box.cos * sy,
		-u * box.left,
		-v * box.top,
	);
	ctx.drawImage(image, 0, 0);
	return tensorPixels(
		ctx.getImageData(0, 0, width, height),
		Math.max(320, width),
		false,
	);
}

async function recognize(
	blob: Blob,
	det: InferenceSession,
	rec: InferenceSession,
	dictionary: string[],
	pass: number,
) {
	const image = await createImageBitmap(blob);
	try {
		const size = detectDimensions(image.width, image.height);
		const ctx = context(size.width, size.height);
		ctx.drawImage(image, 0, 0, size.width, size.height);
		progress(pass, 0);
		const detection = await infer(
			det,
			tensorPixels(
				ctx.getImageData(0, 0, size.width, size.height),
				size.width,
				true,
			),
		);
		let regions: TextRegion[];
		try {
			const [batch, channels, h, w] = detection.dims;
			if (
				batch !== 1 ||
				channels !== 1 ||
				h !== size.height ||
				w !== size.width ||
				!(detection.data instanceof Float32Array)
			)
				throw new Error("Unexpected detection shape");
			regions = detectRegions(detection.data, w, h);
		} finally {
			detection.dispose();
		}
		const lines: string[] = [];
		for (const [i, box] of regions.entries()) {
			const output = await infer(
				rec,
				recognitionInput(image, box, size.width, size.height),
			);
			try {
				const [batch, steps, classes] = output.dims;
				if (batch !== 1 || !(output.data instanceof Float32Array))
					throw new Error("Unexpected CTC output");
				const line = decodeCtc(output.data, steps, classes, dictionary);
				if (line) lines.push(line);
			} finally {
				output.dispose();
			}
			progress(pass, (i + 1) / regions.length);
		}
		return lines.join("\n");
	} finally {
		image.close();
	}
}

let started = false;
self.onmessage = async (event: MessageEvent<OcrRequest>) => {
	if (started) return;
	started = true;
	const { original, enhanced, assetBase } = event.data;
	try {
		const base = new URL("paddle/", assetBase);
		if (base.origin !== self.location.origin)
			throw new Error("Unexpected OCR origin");
		env.wasm.numThreads = 1;
		env.wasm.proxy = false;
		env.wasm.wasmPaths = new URL("runtime/", base).href;
		const fetchAsset = async (name: string) => {
			const response = await fetch(new URL(name, base), {
				credentials: "omit",
				redirect: "error",
				referrerPolicy: "no-referrer",
			});
			if (!response.ok) throw new Error("Could not load local OCR asset");
			return response;
		};
		progress(1, 0, "loading");
		const dictionary: unknown = await (
			await fetchAsset("dictionary.json")
		).json();
		if (
			!Array.isArray(dictionary) ||
			dictionary.length !== 18710 ||
			dictionary.some((c) => typeof c !== "string")
		)
			throw new Error("Invalid recognition dictionary");
		const options: InferenceSession.SessionOptions = {
			executionProviders: ["wasm"],
			graphOptimizationLevel: "all",
		};
		const det = await InferenceSession.create(
			await (await fetchAsset("det.onnx")).arrayBuffer(),
			options,
		);
		try {
			const rec = await InferenceSession.create(
				await (await fetchAsset("rec.onnx")).arrayBuffer(),
				options,
			);
			try {
				const text = await recognize(original, det, rec, dictionary, 1);
				let alternate = "";
				try {
					alternate = await recognize(enhanced, det, rec, dictionary, 2);
				} catch {
					/* retain completed original reading */
				}
				reply({
					type: "result",
					text: text.trim() ? text : alternate,
					alternate,
				});
			} finally {
				await rec.release();
			}
		} finally {
			await det.release();
		}
	} catch {
		reply({ type: "error" });
	}
};
