import { afterEach, describe, expect, it, vi } from "vitest";
import { fetchRelease, parseRelease } from "../src/platform/app-version";

const release = { version: "a".repeat(24), commit: "b".repeat(40) };

afterEach(() => vi.unstubAllGlobals());

describe("release metadata", () => {
	it("validates build and optional commit", () => {
		expect(parseRelease(release)).toEqual(release);
		expect(parseRelease({ ...release, commit: null }).commit).toBeNull();
		for (const invalid of [
			null,
			{},
			{ ...release, version: "bad" },
			{ ...release, commit: "bad" },
		])
			expect(() => parseRelease(invalid)).toThrow();
	});
	it("fetches only same-origin release metadata without cache or credentials", async () => {
		const fetch = vi.fn(async () => Response.json(release));
		vi.stubGlobal("fetch", fetch);
		const signal = new AbortController().signal;
		expect(
			await fetchRelease(new URL("https://example.test/"), signal),
		).toEqual(release);
		expect(fetch).toHaveBeenCalledWith(
			new URL("https://example.test/version.json"),
			{
				cache: "no-store",
				credentials: "omit",
				redirect: "error",
				referrerPolicy: "no-referrer",
				signal,
			},
		);
	});
	it("rejects unsuccessful or malformed responses", async () => {
		for (const response of [
			new Response("offline", { status: 503 }),
			new Response("<html/>"),
			Response.json({ version: "bad" }),
		]) {
			vi.stubGlobal(
				"fetch",
				vi.fn(async () => response),
			);
			await expect(
				fetchRelease(
					new URL("https://example.test/"),
					new AbortController().signal,
				),
			).rejects.toThrow();
		}
	});
});
