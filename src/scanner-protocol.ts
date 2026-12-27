export type RetailFormat = "EAN13" | "EAN8" | "UPCA";
export type ScanMatch = { code: string; format: RetailFormat };
export type DecoderReply =
	| { type: "ready" }
	| { type: "result"; match: ScanMatch | null; ambiguous: boolean }
	| { type: "error" };
