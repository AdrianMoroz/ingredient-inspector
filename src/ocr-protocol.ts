export const OCR_LANGUAGES = ["eng", "lit", "pol"] as const;
export type OcrLanguage = (typeof OCR_LANGUAGES)[number];

export type OcrRequest = {
	image: Blob;
	language: OcrLanguage;
	assetBase: string;
};

export type OcrReply =
	| { type: "progress"; stage: string; progress: number }
	| { type: "result"; text: string }
	| { type: "error" };
