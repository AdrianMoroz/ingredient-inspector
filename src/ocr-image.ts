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
