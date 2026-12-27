export type RetailFormat = "EAN13" | "EAN8" | "UPCA";
export type ScanMatch = { code: string; format: RetailFormat };
export type DecoderReply =
	| { type: "ready"; native: boolean }
	| { type: "result"; matches: ScanMatch[] }
	| { type: "error" };
