import { describe, expect, it, vi } from "vitest";
import { createNativeDecoder } from "../src/barcode/native-barcode";

describe("optional browser-native barcode detector", () => {
	it("returns null when the browser does not support native retail scanning", async () => {
		expect(await createNativeDecoder(undefined)).toBeNull();
		class Unsupported {
			static async getSupportedFormats() {
				return ["qr_code"];
			}
			async detect() {
				return [];
			}
		}
		expect(await createNativeDecoder(Unsupported)).toBeNull();
	});
	it("requests only available retail formats and discards invalid readings", async () => {
		const configure = vi.fn();
		class Supported {
			static async getSupportedFormats() {
				return ["ean_13", "qr_code"];
			}
			constructor(options: { formats: string[] }) {
				configure(options);
			}
			async detect() {
				return [
					{ rawValue: "4006381333931", format: "ean_13" },
					{ rawValue: "4006381333932", format: "ean_13" },
					{ rawValue: "4006381333931", format: "qr_code" },
				];
			}
		}
		const detector = await createNativeDecoder(Supported);
		expect(configure).toHaveBeenCalledWith({ formats: ["ean_13"] });
		expect(await detector?.detect(new Blob())).toEqual([
			{ code: "4006381333931", format: "EAN13" },
		]);
	});
	it("disables a failing native detector so ZXing remains available", async () => {
		const detect = vi.fn(async () => {
			throw new Error("not supported");
		});
		class Broken {
			static async getSupportedFormats() {
				return ["ean_13"];
			}
			detect = detect;
		}
		const detector = await createNativeDecoder(Broken);
		expect(await detector?.detect(new Blob())).toEqual([]);
		expect(await detector?.detect(new Blob())).toEqual([]);
		expect(detect).toHaveBeenCalledTimes(1);
	});
	it("times out a nonresponding native detector without blocking the fallback", async () => {
		class Stuck {
			static async getSupportedFormats() {
				return ["ean_13"];
			}
			detect = vi.fn(() => new Promise<never>(() => undefined));
		}
		const detector = await createNativeDecoder(Stuck, 10);
		expect(await detector?.detect(new Blob())).toEqual([]);
	});
});
