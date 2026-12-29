import { render } from "preact";
import { useEffect, useRef, useState } from "preact/hooks";
import { expandUpce, isValidGtin } from "./barcode";
import { parseBarcodeHandoff } from "./barcode-handoff";
import { BrowserHelp } from "./browser-help";
import { browserSupport, likelyInAppBrowser } from "./browser-support";
import { CameraScanner } from "./camera-scanner";
import kit from "./field-kit.svg?no-inline";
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
	const [mode, setMode] = useState<
		"home" | "barcode" | "label" | "manual" | "watchlist"
	>("home");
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
	const previous = useRef(mode);
	useEffect(() => {
		if (previous.current === mode) return;
		previous.current = mode;
		document
			.querySelector<HTMLElement>("main h2")
			?.focus({ preventScroll: true });
		window.scrollTo(0, 0);
	}, [mode]);
	const terms = watchlist.terms;
	return (
		<main class={mode === "home" ? "home" : "tool"}>
			{mode === "home" ? (
				<>
					<header>
						<h1>Ingredient Inspector</h1>
						<img src={kit} alt="" width="336" height="190" />
					</header>
					<h2 class="home-title" tabIndex={-1}>
						Check a label
					</h2>
					<p>Look for ingredients on your watchlist in food and cosmetics.</p>
					<nav aria-label="Check a label">
						<button
							type="button"
							class="primary"
							onClick={() => setMode("label")}
						>
							Photograph ingredients
						</button>
						<button type="button" onClick={() => setMode("manual")}>
							Paste or type text
						</button>
						<button type="button" onClick={() => setMode("barcode")}>
							Scan a barcode
						</button>
						<button
							class="list-link"
							type="button"
							onClick={() => setMode("watchlist")}
						>
							<span>
								My watchlist ({terms.length})
								<small>
									{terms.slice(0, 3).join(", ") ||
										"Add ingredients to look for"}
									{terms.length > 3 ? "…" : ""}
								</small>
							</span>
							<span class="edit-link">Edit →</span>
						</button>
					</nav>
					<p class="privacy">Photos and label text stay on this device.</p>
				</>
			) : (
				<nav class="tabs" aria-label="Tools">
					<button type="button" onClick={() => setMode("home")}>
						← Home
					</button>
					<button
						type="button"
						aria-pressed={mode === "watchlist"}
						onClick={() => setMode("watchlist")}
					>
						My watchlist ({terms.length})
					</button>
				</nav>
			)}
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
			{mode === "home" ? null : mode === "label" || mode === "manual" ? (
				<LabelOcr
					key={mode}
					manual={mode === "manual"}
					onReset={() => {
						setLabelText("");
						setMode("home");
					}}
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
			<p class="privacy">
				{lookupEnabled
					? "Optional online product lookup is available."
					: "Online lookup is not enabled yet."}
			</p>
			{mode !== "home" && (
				<nav class="tabs" aria-label="Other ways to check">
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
						Photograph ingredients
					</button>
					<button
						type="button"
						aria-pressed={mode === "manual"}
						onClick={() => setMode("manual")}
					>
						Paste or type text
					</button>
				</nav>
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
