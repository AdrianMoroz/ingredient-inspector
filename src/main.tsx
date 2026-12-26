import { render } from "preact";
import { useEffect, useState } from "preact/hooks";
import { isValidGtin } from "./barcode";
import { CameraScanner } from "./camera-scanner";
import { LabelOcr } from "./label-ocr";
import {
	readWatchlist,
	WATCHLIST_KEY,
	type Watchlist,
	writeWatchlist,
} from "./watchlist";
import { WatchlistPanel } from "./watchlist-panel";
import "./style.css";

function App() {
	const [mode, setMode] = useState<"barcode" | "label" | "watchlist">(
		"barcode",
	);
	const [watchlist, setWatchlist] = useState(() =>
		readWatchlist(() => window.localStorage),
	);
	useEffect(() => {
		const sync = (event: StorageEvent) => {
			if (event.key === WATCHLIST_KEY || event.key === null)
				setWatchlist(readWatchlist(() => window.localStorage));
		};
		window.addEventListener("storage", sync);
		return () => window.removeEventListener("storage", sync);
	}, []);
	function updateWatchlist(terms: Watchlist) {
		const saved = writeWatchlist(() => window.localStorage, terms);
		setWatchlist({ terms, status: saved ? "ok" : "unavailable" });
	}
	const [labelText, setLabelText] = useState("");
	const [barcode, setBarcode] = useState("");
	const [result, setResult] = useState<string | null>(null);
	return (
		<main>
			<p class="eyebrow">Development prototype</p>
			<h1>Ingredient Inspector</h1>
			<p>
				This experiment reads retail barcodes and ingredient labels locally.
				Product lookup is not available yet.
			</p>
			<nav aria-label="Experiment mode">
				<button
					type="button"
					aria-pressed={mode === "barcode"}
					onClick={() => setMode("barcode")}
				>
					Barcode
				</button>
				<button
					type="button"
					aria-pressed={mode === "label"}
					onClick={() => setMode("label")}
				>
					Label OCR
				</button>
				<button
					type="button"
					aria-pressed={mode === "watchlist"}
					onClick={() => setMode("watchlist")}
				>
					Watchlist ({watchlist.terms.length})
				</button>
			</nav>
			{mode === "label" ? (
				<LabelOcr
					terms={watchlist.terms}
					text={labelText}
					setText={setLabelText}
				/>
			) : mode === "watchlist" ? (
				<WatchlistPanel watchlist={watchlist} onChange={updateWatchlist} />
			) : (
				<>
					<CameraScanner
						onMatch={({ code, format }) => {
							setBarcode(code);
							setResult(
								`Scanned ${format}: ${code}. No product lookup performed.`,
							);
						}}
					/>
					<form
						onSubmit={(event) => {
							event.preventDefault();
							setResult(
								isValidGtin(barcode.trim())
									? "Valid GTIN check digit. No product lookup performed."
									: "Invalid GTIN format or check digit.",
							);
						}}
					>
						<label htmlFor="barcode">Retail barcode (GTIN)</label>
						<input
							id="barcode"
							inputMode="numeric"
							autoComplete="off"
							maxLength={14}
							value={barcode}
							onInput={(event) => {
								setBarcode(event.currentTarget.value);
								setResult(null);
							}}
						/>
						<button type="submit">Validate barcode</button>
					</form>
					<p role="status">{result}</p>
				</>
			)}
		</main>
	);
}

const root = document.getElementById("app");
if (!root) throw new Error("Missing application root");
render(<App />, root);
