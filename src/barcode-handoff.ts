import { isValidGtin } from "./barcode";

export function parseBarcodeHandoff(hash: string): string | null {
	const match = /^#barcode=([0-9]{8,14})$/.exec(hash);
	return match && isValidGtin(match[1]) ? match[1] : null;
}
