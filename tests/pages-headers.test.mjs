import { readFile } from "node:fs/promises";
import { describe, expect, it } from "vitest";
import {
	parsePagesHeaders,
	previewHeaders,
} from "../scripts/pages-preview.mjs";

describe("Pages deployment header policy", () => {
	it("revalidates stable URLs and caches only fingerprinted assets immutably", async () => {
		const rules = parsePagesHeaders(await readFile("public/_headers", "utf8"));
		for (const path of [
			"/",
			"/sw.js",
			"/manifest.webmanifest",
			"/ocr/worker.min.js",
			"/ocr/lang/eng.traineddata",
		]) {
			const headers = previewHeaders(rules, path);
			expect(headers["cache-control"]).toBe("no-cache");
			expect(headers["content-security-policy"]).toContain(
				"connect-src 'self';",
			);
			expect(headers["content-security-policy"]).not.toContain("'unsafe-eval'");
		}
		expect(previewHeaders(rules, "/assets/index-xyz.js")["cache-control"]).toBe(
			"public, max-age=31536000, immutable",
		);
		expect(
			previewHeaders(rules, "/ocr/lang/eng.traineddata")["content-type"],
		).toBe("application/octet-stream");
	});
	it("rejects unsupported rule syntax instead of silently ignoring it", () => {
		expect(() => parsePagesHeaders("/foo/:param\n  Header: value")).toThrow();
	});
});
