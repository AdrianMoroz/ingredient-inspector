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
export function boundedDimensions(width: number, height: number) {
	if (
		!Number.isFinite(width) ||
		!Number.isFinite(height) ||
		width < 1 ||
		height < 1
	) {
		throw new Error("Invalid image dimensions");
	}
	const scale = Math.min(1, MAX_IMAGE_EDGE / Math.max(width, height));
	return {
		width: Math.max(1, Math.round(width * scale)),
		height: Math.max(1, Math.round(height * scale)),
	};
}

/** Decode the user's local file and normalise to PNG. No remote URLs are accepted. */
export async function prepareImage(file: File): Promise<Blob> {
	if (!isSupportedImage(file)) throw new Error("Unsupported image");
	const bitmap = await createImageBitmap(file);
	try {
		const { width, height } = boundedDimensions(bitmap.width, bitmap.height);
		const canvas = document.createElement("canvas");
		canvas.width = width;
		canvas.height = height;
		const ctx = canvas.getContext("2d");
		if (!ctx) throw new Error("Image canvas unavailable");
		ctx.fillStyle = "white";
		ctx.fillRect(0, 0, width, height);
		ctx.drawImage(bitmap, 0, 0, width, height);
		return await new Promise<Blob>((resolve, reject) => {
			canvas.toBlob(
				(blob) =>
					blob ? resolve(blob) : reject(new Error("Image encoding failed")),
				"image/png",
			);
		});
	} finally {
		bitmap.close();
	}
}
