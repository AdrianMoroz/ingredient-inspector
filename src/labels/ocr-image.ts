export const MAX_IMAGE_BYTES = 16 * 1024 * 1024;
export const MAX_IMAGE_EDGE = 2500;

export function isSupportedImage(file: Pick<File, "type" | "size">): boolean {
	return (
		["image/jpeg", "image/png", "image/webp"].includes(file.type) &&
		file.size > 0 &&
		file.size <= MAX_IMAGE_BYTES
	);
}

/** Limit pixels passed to OCR; never upscale text. */
export function boundedDimensions(
	width: number,
	height: number,
	maxEdge = MAX_IMAGE_EDGE,
) {
	if (
		!Number.isFinite(width) ||
		!Number.isFinite(height) ||
		width < 1 ||
		height < 1
	) {
		throw new Error("Invalid image dimensions");
	}
	const scale = Math.min(1, maxEdge / Math.max(width, height));
	return {
		width: Math.max(1, Math.round(width * scale)),
		height: Math.max(1, Math.round(height * scale)),
	};
}

type DecodedImage = {
	source: CanvasImageSource;
	width: number;
	height: number;
	release: () => void;
};

async function decodeLocalImage(
	file: File,
	signal?: AbortSignal,
): Promise<DecodedImage> {
	if (typeof createImageBitmap === "function") {
		const bitmap = await createImageBitmap(file);
		if (signal?.aborted) {
			bitmap.close();
			throw new Error("Image decoding cancelled");
		}
		return {
			source: bitmap,
			width: bitmap.width,
			height: bitmap.height,
			release: () => bitmap.close(),
		};
	}
	// Older embedded browsers may lack createImageBitmap. The blob URL is local,
	// and is revoked on success or failure.
	const url = URL.createObjectURL(file);
	const image = new Image();
	try {
		await new Promise<void>((resolve, reject) => {
			const cleanup = () => {
				signal?.removeEventListener("abort", cancel);
				image.onload = null;
				image.onerror = null;
			};
			const cancel = () => {
				cleanup();
				image.removeAttribute("src");
				reject(new Error("Image decoding cancelled"));
			};
			image.onload = () => {
				cleanup();
				resolve();
			};
			image.onerror = () => {
				cleanup();
				reject(new Error("Image decoding failed"));
			};
			if (signal?.aborted) {
				cancel();
				return;
			}
			signal?.addEventListener("abort", cancel, { once: true });
			image.src = url;
		});
		return {
			source: image,
			width: image.naturalWidth,
			height: image.naturalHeight,
			release: () => URL.revokeObjectURL(url),
		};
	} catch (error) {
		URL.revokeObjectURL(url);
		throw error;
	}
}

/** Decode the user's local file and normalise to PNG. No remote URLs are accepted. */
export async function prepareImage(
	file: File,
	signal?: AbortSignal,
	maxEdge = MAX_IMAGE_EDGE,
): Promise<Blob> {
	if (!isSupportedImage(file)) throw new Error("Unsupported image");
	const image = await decodeLocalImage(file, signal);
	try {
		const { width, height } = boundedDimensions(
			image.width,
			image.height,
			maxEdge,
		);
		const canvas = document.createElement("canvas");
		canvas.width = width;
		canvas.height = height;
		const ctx = canvas.getContext("2d");
		if (!ctx) throw new Error("Image canvas unavailable");
		ctx.fillStyle = "white";
		ctx.fillRect(0, 0, width, height);
		ctx.drawImage(image.source, 0, 0, width, height);
		return await new Promise<Blob>((resolve, reject) => {
			canvas.toBlob(
				(blob) =>
					blob ? resolve(blob) : reject(new Error("Image encoding failed")),
				"image/png",
			);
		});
	} finally {
		image.release();
	}
}

export type CropRegion = {
	left: number;
	top: number;
	right: number;
	bottom: number;
};
export const FULL_REGION: CropRegion = { left: 0, top: 0, right: 1, bottom: 1 };

export function cropDimensions(
	width: number,
	height: number,
	region: CropRegion,
) {
	if (
		!Number.isFinite(width) ||
		!Number.isFinite(height) ||
		width < 1 ||
		height < 1 ||
		!Object.values(region).every(
			(n) => Number.isFinite(n) && n >= 0 && n <= 1,
		) ||
		region.right <= region.left ||
		region.bottom <= region.top
	)
		throw new Error("Invalid crop");
	const x = Math.floor(region.left * width);
	const y = Math.floor(region.top * height);
	return {
		x,
		y,
		width: Math.max(1, Math.ceil(region.right * width) - x),
		height: Math.max(1, Math.ceil(region.bottom * height) - y),
	};
}

/** Crop before scaling, preserving small text instead of resizing the whole photo. */
export function ocrDimensions(width: number, height: number, cropped: boolean) {
	const scale = Math.min(
		cropped ? 3 : 2,
		3600 / Math.max(width, height),
		Math.sqrt(6_000_000 / (width * height)),
	);
	return {
		width: Math.max(1, Math.floor(width * scale)),
		height: Math.max(1, Math.floor(height * scale)),
	};
}

/** Percentile contrast stretch and modest unsharp masking, without inventing text. */
export function enhanceOcrPixels(
	data: Uint8ClampedArray,
	width: number,
	height: number,
) {
	const count = width * height;
	if (!Number.isSafeInteger(count) || count < 1 || data.length !== count * 4)
		throw new Error("Invalid pixels");
	const gray = new Uint8Array(count);
	const histogram = new Uint32Array(256);
	for (let i = 0; i < count; i++) {
		const j = i * 4;
		const value = Math.round(
			0.299 * data[j] + 0.587 * data[j + 1] + 0.114 * data[j + 2],
		);
		gray[i] = value;
		histogram[value]++;
	}
	const cutoff = Math.floor(count * 0.01);
	let low = 0,
		high = 255,
		sum = 0;
	for (; low < 255; low++) {
		sum += histogram[low];
		if (sum > cutoff) break;
	}
	sum = 0;
	for (; high > low; high--) {
		sum += histogram[high];
		if (sum > cutoff) break;
	}
	const range = high - low;
	if (range < 8) return;
	for (let i = 0; i < count; i++)
		gray[i] = Math.round(
			Math.max(0, Math.min(255, ((gray[i] - low) * 255) / range)),
		);
	// A 3x3 neighborhood sharpens glyph edges without thresholding away faint strokes.
	for (let y = 0; y < height; y++) {
		for (let x = 0; x < width; x++) {
			const i = y * width + x;
			const center = gray[i];
			let value = center;
			if (x > 0 && x < width - 1 && y > 0 && y < height - 1) {
				const sum =
					gray[i - width - 1] +
					gray[i - width] +
					gray[i - width + 1] +
					gray[i - 1] +
					center +
					gray[i + 1] +
					gray[i + width - 1] +
					gray[i + width] +
					gray[i + width + 1];
				value = Math.max(0, Math.min(255, center + 1.6 * (center - sum / 9)));
			}
			const j = i * 4;
			data[j] = data[j + 1] = data[j + 2] = value;
		}
	}
}

function png(canvas: HTMLCanvasElement): Promise<Blob> {
	return new Promise((resolve, reject) =>
		canvas.toBlob(
			(blob) =>
				blob ? resolve(blob) : reject(new Error("Image encoding failed")),
			"image/png",
		),
	);
}

export async function prepareOcrImage(
	file: File,
	region: CropRegion,
	signal?: AbortSignal,
) {
	if (!isSupportedImage(file)) throw new Error("Unsupported image");
	const image = await decodeLocalImage(file, signal);
	const canvas = document.createElement("canvas");
	try {
		const crop = cropDimensions(image.width, image.height, region);
		const cropped = crop.width < image.width || crop.height < image.height;
		const output = ocrDimensions(crop.width, crop.height, cropped);
		canvas.width = output.width;
		canvas.height = output.height;
		const ctx = canvas.getContext("2d", { willReadFrequently: true });
		if (!ctx) throw new Error("Image canvas unavailable");
		ctx.fillStyle = "white";
		ctx.fillRect(0, 0, output.width, output.height);
		ctx.imageSmoothingQuality = "high";
		ctx.drawImage(
			image.source,
			crop.x,
			crop.y,
			crop.width,
			crop.height,
			0,
			0,
			output.width,
			output.height,
		);
		const original = await png(canvas);
		if (signal?.aborted) throw new Error("Image processing cancelled");
		const pixels = ctx.getImageData(0, 0, output.width, output.height);
		enhanceOcrPixels(pixels.data, output.width, output.height);
		ctx.putImageData(pixels, 0, 0);
		const enhanced = await png(canvas);
		if (signal?.aborted) throw new Error("Image processing cancelled");
		return { original, enhanced, cropped };
	} finally {
		image.release();
		canvas.width = canvas.height = 0;
	}
}
