import { readFile } from "node:fs/promises";
import { describe, expect, it } from "vitest";
import {
	parseStaticHeaders,
	previewHeaders,
} from "../scripts/static-preview.mjs";

describe("Workers Static Assets deployment header policy", () => {
	it("revalidates stable URLs and caches only fingerprinted assets immutably", async () => {
		const rules = parseStaticHeaders(await readFile("public/_headers", "utf8"));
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
		expect(previewHeaders(rules, "/version.json")["cache-control"]).toBe(
			"no-store",
		);
		expect(previewHeaders(rules, "/version.json")["content-type"]).toBe(
			"application/json",
		);
		expect(previewHeaders(rules, "/assets/index-xyz.js")["cache-control"]).toBe(
			"public, max-age=31536000, immutable",
		);
		expect(
			previewHeaders(rules, "/ocr/lang/eng.traineddata")["content-type"],
		).toBe("application/octet-stream");
	});
	it("rejects unsupported rule syntax instead of silently ignoring it", () => {
		expect(() => parseStaticHeaders("/foo/:param\n  Header: value")).toThrow();
	});
});

describe("asset-only Wrangler configuration", () => {
	it("deploys only static files without application code, bindings, or preview URLs", async () => {
		const config = JSON.parse(await readFile("wrangler.json", "utf8"));
		expect(Object.keys(config).sort()).toEqual(
			[
				"assets",
				"compatibility_date",
				"name",
				"observability",
				"preview_urls",
				"workers_dev",
			].sort(),
		);
		expect(config.assets).toEqual({
			directory: "./dist",
			html_handling: "auto-trailing-slash",
			not_found_handling: "404-page",
		});
		expect(config.workers_dev).toBe(true);
		expect(config.preview_urls).toBe(false);
		expect(config.observability).toEqual({ enabled: false });
	});
	it("matches header rules alphabetically regardless of their file order", () => {
		const rules = parseStaticHeaders(
			"/assets/*\n  ! Cache-Control\n  Cache-Control: immutable\n/*\n  Cache-Control: no-cache",
		);
		expect(previewHeaders(rules, "/assets/index.js")["cache-control"]).toBe(
			"immutable",
		);
	});
});
