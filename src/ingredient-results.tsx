import { useMemo } from "preact/hooks";
import { inspectIngredients } from "./ingredient-match";

export function IngredientResults({
	text,
	terms,
}: {
	text: string;
	terms: readonly string[];
}) {
	const result = useMemo(() => inspectIngredients(text, terms), [text, terms]);
	const hasText = result.text.trim().length > 0;
	return (
		<div class="results">
			<h3>
				{hasText && terms.length
					? result.found.length === 0
						? "No matches"
						: result.found.length === 1
							? "1 match"
							: `${result.found.length} matches`
					: "Watchlist results"}
			</h3>
			{!hasText ? (
				<p>Insufficient information — no ingredient text to inspect.</p>
			) : (
				<>
					<p
						class={result.found.length ? "hit" : "checking"}
						aria-live="polite"
					>
						{terms.length === 0
							? "Add ingredients to your watchlist to check this text."
							: result.found.length
								? `Matches found: ${result.found.join(", ")}`
								: "No watchlist terms detected in the available text."}
					</p>
					{result.truncated && (
						<p>
							Text exceeds the inspection limit. Only the first 32,000
							characters were checked.
						</p>
					)}
					<details open>
						<summary>Text evidence</summary>
						<p class="text-evidence">
							{result.spans.map((span, index) => (
								<span key={span.start}>
									{result.text.slice(
										index === 0 ? 0 : result.spans[index - 1].end,
										span.start,
									)}
									<mark>{result.text.slice(span.start, span.end)}</mark>
								</span>
							))}
							{result.text.slice(result.spans.at(-1)?.end ?? 0)}
						</p>
					</details>
				</>
			)}
			<p>
				<strong>Check the package</strong>
				<br />
				Text matching only. Labels, OCR and aliases may be incomplete or
				incorrect. No match is not proof of absence. Always check the current
				packaging.
			</p>
		</div>
	);
}
