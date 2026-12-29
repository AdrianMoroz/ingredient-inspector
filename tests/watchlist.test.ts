import { describe, expect, it } from "vitest";
import {
	addTerm,
	decodeWatchlist,
	MAX_TERMS,
	readWatchlist,
	WATCHLIST_KEY,
	writeWatchlist,
} from "../src/watchlist/watchlist";

describe("watchlist validation and persistence", () => {
	it("normalizes whitespace and Unicode, rejects duplicate names", () => {
		const terms = addTerm([], "  Cafe\u0301  extract ");
		expect(terms).toEqual(["Café extract"]);
		expect(() => addTerm(terms, "CAFÉ extract")).toThrow();
	});
	it("rejects empty, long and control-only terms and bounds list length", () => {
		for (const invalid of ["", "  ", ".*", "a".repeat(101), "abc\u202e"]) {
			expect(() => addTerm([], invalid)).toThrow();
		}
		expect(() =>
			addTerm(
				Array.from({ length: MAX_TERMS }, (_, i) => String(i)),
				"extra",
			),
		).toThrow();
	});
	it("validates persisted schema and rejects unsupported versions", () => {
		expect(decodeWatchlist('{"version":1,"terms":["Geraniol"]}')).toEqual([
			"Geraniol",
		]);
		for (const bad of [
			"{",
			"null",
			'{"version":2,"terms":[]}',
			'{"version":1,"terms":[5]}',
			'{"version":1,"terms":["a","A"]}',
			" ".repeat(32001),
		]) {
			expect(() => decodeWatchlist(bad)).toThrow();
		}
	});
	it("reads, writes and removes only the watchlist key", () => {
		const values = new Map<string, string>([["unrelated", "preserved"]]);
		const storage = {
			getItem: (key: string) => values.get(key) ?? null,
			setItem: (key: string, value: string) => {
				values.set(key, value);
			},
			removeItem: (key: string) => {
				values.delete(key);
			},
		};
		expect(readWatchlist(() => storage)).toEqual({ terms: [], status: "ok" });
		expect(writeWatchlist(() => storage, ["Geraniol"])).toBe(true);
		expect(readWatchlist(() => storage)).toEqual({
			terms: ["Geraniol"],
			status: "ok",
		});
		expect(writeWatchlist(() => storage, [])).toBe(true);
		expect(values.has(WATCHLIST_KEY)).toBe(false);
		expect(values.get("unrelated")).toBe("preserved");
	});
	it("handles inaccessible or corrupt storage without throwing", () => {
		const denied = () => {
			throw new Error("blocked");
		};
		expect(readWatchlist(denied).status).toBe("unavailable");
		expect(writeWatchlist(denied, ["Geraniol"])).toBe(false);
		expect(readWatchlist(() => ({ getItem: () => "not JSON" })).status).toBe(
			"invalid",
		);
	});
});
