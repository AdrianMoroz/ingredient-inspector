export const OCR_LANGUAGES = ["eng", "lit", "pol"] as const;
export type OcrLanguage = (typeof OCR_LANGUAGES)[number];

export type OcrRequest = {
	original: Blob;
	enhanced: Blob;
	cropped: boolean;
	language: OcrLanguage;
	assetBase: string;
};

export type OcrReply =
	| { type: "progress"; stage: string; progress: number; pass: number }
	| { type: "result"; text: string; alternate: string }
	| { type: "error" };
