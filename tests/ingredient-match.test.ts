import { describe, expect, it } from "vitest";
import { inspectIngredients } from "../src/watchlist/ingredient-match";
import { MAX_LABEL_LENGTH } from "../src/watchlist/watchlist";

describe("literal Unicode ingredient matching", () => {
	it("matches case-insensitively with accurate evidence spans", () => {
		const result = inspectIngredients("Aqua, GERANIOL; geraniol.", [
			"Geraniol",
			"Linalool",
		]);
		expect(result.found).toEqual(["Geraniol"]);
		expect(
			result.spans.map(({ start, end }) => result.text.slice(start, end)),
		).toEqual(["GERANIOL", "geraniol"]);
	});
	it("does not match substrings embedded in letters or numbers", () => {
		expect(
			inspectIngredients("geraniolate, xgeraniol, geraniol2, naïvemilk", [
				"Geraniol",
				"milk",
			]).found,
		).toEqual([]);
	});
	it("accepts Polish and Lithuanian text and canonical equivalents", () => {
		expect(
			inspectIngredients("PIENO BALTYMAI, OLEJ Z ORZECHO\u0301W, ŁÓDŹ", [
				"pieno baltymai",
				"orzechów",
				"łódź",
			]).found,
		).toEqual(["pieno baltymai", "orzechów", "łódź"]);
	});
	it("matches phrases across whitespace and merges overlapping evidence", () => {
		const result = inspectIngredients("Aqua, sodium\n chloride", [
			"sodium chloride",
			"chloride",
		]);
		expect(result.found).toEqual(["sodium chloride", "chloride"]);
		expect(
			result.spans.map(({ start, end }) => result.text.slice(start, end)),
		).toEqual(["sodium\n chloride"]);
	});
	it("treats metacharacters literally", () => {
		expect(
			inspectIngredients("Aqua, E 100, alpha+beta, alphaXbeta", [
				"E 100",
				"alpha+beta",
				"a.*",
			]).found,
		).toEqual(["E 100", "alpha+beta"]);
	});
	it("does not infer translations, synonyms or chemical equivalence", () => {
		expect(
			inspectIngredients("Parfum, Linalool, Geraniolas", ["Geraniol"]).found,
		).toEqual([]);
	});
	it("bounds inspected input and excludes a cut-off token", () => {
		const result = inspectIngredients(
			`${" ".repeat(MAX_LABEL_LENGTH - 8)}Geraniolate`,
			["Geraniol"],
		);
		expect(result.truncated).toBe(true);
		expect(result.found).toEqual([]);
	});
	it("returns no evidence for missing text or watchlist", () => {
		expect(inspectIngredients("", ["Geraniol"]).spans).toEqual([]);
		expect(inspectIngredients("Geraniol", []).found).toEqual([]);
	});
});

describe("watchlist-only possible OCR matches", () => {
	it.each([
		["Linalool", "Linaloal", "Linaloal", 1],
		["Avena Sativa", "Avena Safiva", "Avena Safiva", 1],
		[
			"Ethylhexyl Palmitate",
			"Thylhexyl Palmitate",
			"Thylhexyl Palmitate",
			1,
		],
		["Benzyl Salicylate", "Benzy\nSalicylate", "Benzy\nSalicylate", 1],
		["Glycerin", "Glycern", "Glycern", 1],
		["Geraniol", "Geranilo", "Geranilo", 1],
		["Ethylhexyl", "Thylhexy", "Thylhexy", 2],
		["Geraniol", "geraniol2", null, 0],
		["Geraniol", "geraniolate", null, 0],
		["Milk", "Mlik", null, 0],
		["E 100", "E 101", null, 0],
		["Benzyl Salicylate", "Benzy, Salicylate", null, 0],
		["Linalool", "Linaloal, Linalool", null, 0],
		["Geraniol", "Aqua, Linaloal", null, 0],
		["orzechów", "orzechow", "orzechow", 1],
		["Geraniol", "Geraniollgi", null, 0],
		[
			"Benzyl Salicylate",
			"Benzyl Salicylatx, Benzy Salicylate",
			"Benzyl Salicylatx",
			1,
		],
		["Ethylhexyl", "Thylhexy, Thylhexyl", "Thylhexyl", 1],
	] as const)("checks %s against %s", (term, source, expected, edits) => {
		const result = inspectIngredients(source, [term]);
		expect(result.text).toBe(source.normalize("NFC"));
		expect(result.possible).toEqual(
			expected === null
				? []
				: [
						{
							term,
							start: source.indexOf(expected),
							end: source.indexOf(expected) + expected.length,
							distance: edits,
						},
					],
		);
		if (expected !== null) {
			expect(result.found).toEqual([]);
			expect(result.spans).toEqual([]);
		}
	});

	it("preserves exact evidence and never suggests a non-watchlist term", () => {
		const result = inspectIngredients("Geraniol, Linaloal, Glycern", [
			"Geraniol",
			"Linalool",
		]);
		expect(result.found).toEqual(["Geraniol"]);
		expect(result.possible.map((match) => match.term)).toEqual(["Linalool"]);
		expect(result.spans).toEqual([{ start: 0, end: 8 }]);
	});

	it("does not compute suggestions on truncated labels", () => {
		expect(
			inspectIngredients(
				"Linaloal" + " ".repeat(MAX_LABEL_LENGTH),
				["Linalool"],
			).possible,
		).toEqual([]);
	});

	it("bounds repeated evidence to one candidate per watchlist term", () => {
		const label = "Linaloal, ".repeat(3000);
		const result = inspectIngredients(label, ["Linalool"]);
		expect(result.possible).toEqual([
			{ term: "Linalool", start: 0, end: 8, distance: 1 },
		]);
	});
});
