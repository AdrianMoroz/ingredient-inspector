import { useMemo } from "preact/hooks";
import { t } from "../i18n";
import { inspectIngredients } from "./ingredient-match";
import type { PossibleMatch } from "./possible-match";

export function PossibleResults({
	text,
	matches,
}: {
	text: string;
	matches: readonly PossibleMatch[];
}) {
	if (!matches.length) return null;
	return (
		<div class="possible-matches" aria-live="polite">
			<p>
				<strong>{t("Possible matches — verify")}</strong>
			</p>
			<ul>
				{matches.map((match) => (
					<li key={match.term}>
						{t(
							"Watchlist: {0} · Similar text: {1}",
							match.term,
							text.slice(match.start, match.end),
						)}
					</li>
				))}
			</ul>
			<p>
				{t(
					"Similar spelling only, not a confirmed match. Compare with the packaging.",
				)}
			</p>
		</div>
	);
}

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
						? result.possible.length
							? t("Watchlist results")
							: t("No matches")
						: result.found.length === 1
							? t("1 match")
							: t("{0} matches", result.found.length)
					: t("Watchlist results")}
			</h3>
			{!hasText ? (
				<p>{t("Insufficient information — no ingredient text to inspect.")}</p>
			) : (
				<>
					<p
						class={result.found.length ? "hit" : "checking"}
						aria-live="polite"
					>
						{terms.length === 0
							? t("Add ingredients to your watchlist to check this text.")
							: result.found.length
								? t("Matches found: {0}", result.found.join(", "))
								: result.possible.length
									? t("No exact watchlist matches detected.")
									: t("No watchlist terms detected in the available text.")}
					</p>
					<PossibleResults text={result.text} matches={result.possible} />
					{result.truncated && (
						<p>
							{t(
								"Text exceeds the inspection limit. Only the first 32,000 characters were checked.",
							)}
						</p>
					)}
					<details open>
						<summary>{t("Text evidence")}</summary>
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
				<strong>{t("Check the package")}</strong>
				<br />
				{t(
					"Text matching only. Labels, OCR and aliases may be incomplete or incorrect. No match is not proof of absence. Always check the current packaging.",
				)}
			</p>
		</div>
	);
}
