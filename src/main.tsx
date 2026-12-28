import { render } from "preact";
import { useEffect, useState } from "preact/hooks";
import { expandUpce, isValidGtin } from "./barcode";
import { parseBarcodeHandoff } from "./barcode-handoff";
import { BrowserHelp } from "./browser-help";
import { browserSupport, likelyInAppBrowser } from "./browser-support";
import { CameraScanner } from "./camera-scanner";
import { LabelOcr } from "./label-ocr";
import type { Provider } from "./product-lookup";
import { ProductLookupPanel } from "./product-lookup-panel";
import { PwaControls } from "./pwa";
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
	const [support] = useState(browserSupport);
	const [likelyEmbedded] = useState(() =>
		likelyInAppBrowser(navigator.userAgent),
	);
	const [browserIssue, setBrowserIssue] = useState(false);
	const [labelText, setLabelText] = useState("");
	const [barcode, setBarcode] = useState("");
	const [provider, setProvider] = useState<Provider>("beauty");
	const lookupEnabled = import.meta.env.VITE_PRODUCT_LOOKUP_ENABLED === "true";
	const [result, setResult] = useState<string | null>(null);
	useEffect(() => {
		const receive = () => {
			const code = parseBarcodeHandoff(window.location.hash);
			if (!code) return;
			setMode("barcode");
			setBarcode(code);
			setResult("Barcode received from a link. No product lookup performed.");
			// Fragment is local; remove it from the visible URL and current history entry.
			window.history.replaceState(
				window.history.state,
				"",
				window.location.pathname + window.location.search,
			);
		};
		receive();
		window.addEventListener("hashchange", receive);
		return () => window.removeEventListener("hashchange", receive);
	}, []);
	return (
		<main>
			<p class="eyebrow">Development prototype</p>
			<h1>Ingredient Inspector</h1>
			<p>
				This experiment reads retail barcodes and ingredient labels locally.
				{lookupEnabled
					? "Optional online product lookup is available."
					: "Online lookup is not enabled yet."}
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
			{likelyEmbedded ? (
				<p>
					You may be viewing this page inside another app. Camera access and
					saved preferences may be limited.{" "}
					<a href="#browser-help">Browser help</a>
				</p>
			) : (
				(browserIssue || !support.camera || !support.ocr) && (
					<p>
						Having trouble with scanning?{" "}
						<a href="#browser-help">Browser help</a>
					</p>
				)
			)}
			{mode === "label" ? (
				<LabelOcr
					terms={watchlist.terms}
					available={support.ocr}
					onBrowserIssue={() => setBrowserIssue(true)}
					text={labelText}
					setText={setLabelText}
				/>
			) : mode === "watchlist" ? (
				<WatchlistPanel watchlist={watchlist} onChange={updateWatchlist} />
			) : (
				<>
					<CameraScanner
						available={support.camera}
						photoAvailable={support.ocr}
						onBrowserIssue={() => setBrowserIssue(true)}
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
						<button
							type="button"
							disabled={!/^[0-9]{8}$/.test(barcode.trim())}
							onClick={() => {
								const expanded = expandUpce(barcode.trim());
								if (expanded) {
									setBarcode(expanded);
									setResult(
										"UPC-E expanded to UPC-A. No product lookup performed.",
									);
								} else setResult("Invalid UPC-E number or check digit.");
							}}
						>
							Expand UPC-E (if printed as UPC-E)
						</button>
						<button
							type="button"
							disabled={!barcode}
							onClick={() => {
								setBarcode("");
								setResult(null);
							}}
						>
							Clear barcode
						</button>
					</form>
					<p role="status" aria-label="Barcode result">
						{result}
					</p>
					<ProductLookupPanel
						key={`${barcode.trim()}-${provider}`}
						barcode={barcode.trim()}
						provider={provider}
						setProvider={setProvider}
						terms={watchlist.terms}
						enabled={lookupEnabled}
						onLookup={() => setResult(null)}
						onManual={() => {
							setLabelText("");
							setMode("label");
						}}
					/>
				</>
			)}
			<PwaControls />
			<BrowserHelp
				likelyEmbedded={likelyEmbedded}
				issue={
					browserIssue ||
					!support.camera ||
					!support.ocr ||
					watchlist.status === "unavailable"
				}
			/>
		</main>
	);
}

const root = document.getElementById("app");
if (!root) throw new Error("Missing application root");
render(<App />, root);
