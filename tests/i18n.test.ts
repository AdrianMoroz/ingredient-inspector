import { expect, it } from "vitest";
import lt from "../src/i18n/lt";
import pl from "../src/i18n/pl";

it("maintains translated messages and placeholders", () => {
	expect(Object.keys(lt).sort()).toEqual(Object.keys(pl).sort());
	for (const messages of [lt, pl]) {
		for (const [key, value] of Object.entries(messages)) {
			expect(value.trim()).not.toBe("");
			const slots = (s: string) => s.match(/\{\d+\}/g)?.sort() ?? [];
			expect(slots(value), key).toEqual(slots(key));
		}
	}
});
