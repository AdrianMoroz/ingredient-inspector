import { useState } from "preact/hooks";
import {
	addTerm,
	MAX_TERM_LENGTH,
	type StoredWatchlist,
	type Watchlist,
} from "./watchlist";

export function WatchlistPanel({
	watchlist,
	onChange,
}: {
	watchlist: StoredWatchlist;
	onChange: (terms: Watchlist) => void;
}) {
	const [entry, setEntry] = useState("");
	const [error, setError] = useState("");
	const invalid = watchlist.status === "invalid";
	return (
		<section aria-label="Personal watchlist">
			<h2 tabIndex={-1}>My watchlist</h2>
			<p>
				Enter the ingredient names you want to find. Add alternate spellings or
				names separately.
			</p>
			<p>
				Saved in this browser only, not encrypted. Clearing site data or using a
				different browser may remove or hide your list.
			</p>
			{watchlist.status === "unavailable" && (
				<p role="alert">
					Browser storage is unavailable. Changes may be lost when you leave.
				</p>
			)}
			{invalid && (
				<p role="alert">
					Saved watchlist could not be read. Reset it before adding ingredients.
				</p>
			)}
			<form
				onSubmit={(event) => {
					event.preventDefault();
					try {
						onChange(addTerm(watchlist.terms, entry));
						setEntry("");
						setError("");
					} catch (err) {
						setError(
							err instanceof Error ? err.message : "Could not add ingredient.",
						);
					}
				}}
			>
				<label htmlFor="watch-term">Ingredient name</label>
				<input
					id="watch-term"
					value={entry}
					maxLength={MAX_TERM_LENGTH}
					placeholder="e.g. Geraniol"
					autoComplete="off"
					disabled={invalid}
					onInput={(event) => setEntry(event.currentTarget.value)}
				/>
				<button type="submit" disabled={invalid}>
					Add ingredient
				</button>
				{error && <p role="alert">{error}</p>}
			</form>
			{watchlist.terms.length === 0 ? (
				<p>No ingredients added yet.</p>
			) : (
				<ul class="watchlist">
					{watchlist.terms.map((term) => (
						<li key={term}>
							<span>{term}</span>
							<button
								type="button"
								aria-label={`Remove ${term}`}
								onClick={() =>
									onChange(watchlist.terms.filter((item) => item !== term))
								}
							>
								Remove
							</button>
						</li>
					))}
				</ul>
			)}
			{(invalid || watchlist.terms.length > 0) && (
				<button
					type="button"
					onClick={() => {
						if (window.confirm("Clear all saved ingredients?")) {
							onChange([]);
							setError("");
						}
					}}
				>
					Reset watchlist
				</button>
			)}
		</section>
	);
}
