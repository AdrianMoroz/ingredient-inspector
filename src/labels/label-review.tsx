import type { ComponentChildren } from "preact";
import { useRef } from "preact/hooks";
import { t } from "../i18n";
import { IngredientResults } from "../watchlist/ingredient-results";
import { MAX_LABEL_LENGTH } from "../watchlist/watchlist";

export type ReviewProps = {
	terms: readonly string[];
	text: string;
	setText: (value: string) => void;
	onReset: () => void;
};

export function ManualEntry(props: ReviewProps) {
	return (
		<section aria-label={t("Manual entry")}>
			<h2 tabIndex={-1}>{t("Enter ingredients")}</h2>
			<p>
				{t(
					"Paste the full ingredient list or type it exactly as it appears on the package.",
				)}
			</p>
			<LabelReview {...props} />
		</section>
	);
}

export function LabelReview({
	text,
	setText,
	terms,
	onReset,
	busy = false,
	children,
}: ReviewProps & {
	busy?: boolean;
	children?: ComponentChildren;
}) {
	const inspection = useRef<HTMLElement>(null);
	const tooLong = text.length > MAX_LABEL_LENGTH;
	return (
		<>
			<label htmlFor="ingredient-text">
				{t("Ingredient text (review and edit)")}
			</label>
			<textarea
				id="ingredient-text"
				rows={8}
				aria-invalid={tooLong}
				aria-describedby={tooLong ? "label-error" : undefined}
				disabled={busy}
				value={text}
				onInput={(event) => setText(event.currentTarget.value)}
			/>
			{tooLong && (
				<p id="label-error" role="alert">
					{t(
						"This label exceeds 32,000 characters. Check it in smaller sections. No results were calculated.",
					)}
				</p>
			)}
			{!busy && !tooLong && (
				<>
					<p class="checking">
						{t(
							terms.length === 1
								? "Checking {0} watchlist term"
								: "Checking {0} watchlist terms",
							terms.length,
						)}
						<br />
						{terms.join(", ") || t("Add ingredients in My watchlist.")}
					</p>
					<button
						type="button"
						class="primary"
						disabled={!text.trim()}
						onClick={() => inspection.current?.focus()}
					>
						{t("Check ingredients")}
					</button>
					<section
						id="inspection"
						ref={inspection}
						aria-label={t("Watchlist results")}
						tabIndex={-1}
					>
						<IngredientResults text={text} terms={terms} />
					</section>
				</>
			)}
			{children}
			{!busy && text && (
				<button type="button" onClick={onReset}>
					{t("Check another label")}
				</button>
			)}
		</>
	);
}
