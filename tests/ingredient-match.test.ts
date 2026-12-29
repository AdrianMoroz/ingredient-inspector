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
