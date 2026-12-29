import { render } from "preact";
import { useEffect, useRef, useState } from "preact/hooks";
import { BarcodeForm } from "./barcode/barcode-form";
import { parseBarcodeHandoff } from "./barcode/barcode-handoff";
import { CameraScanner } from "./barcode/camera-scanner";
import kit from "./field-kit.svg?no-inline";
import {
	isLanguage,
	languages,
	preferredLanguage,
	selectLanguage,
	t,
} from "./i18n";
import { LabelOcr } from "./labels/label-ocr";
import { ManualEntry } from "./labels/label-review";
import type { Provider } from "./lookup/product-lookup";
import { ProductLookupPanel } from "./lookup/product-lookup-panel";
import { BrowserHelp } from "./platform/browser-help";
import { browserSupport, likelyInAppBrowser } from "./platform/browser-support";
import { PwaControls } from "./platform/pwa";
import { useWatchlist } from "./watchlist/use-watchlist";
import { WatchlistPanel } from "./watchlist/watchlist-panel";
import "./style.css";

const initialLanguage = preferredLanguage();
selectLanguage(initialLanguage, false);

function App() {
	const [language, setLanguage] = useState(initialLanguage);
	const [mode, setMode] = useState<
		"home" | "barcode" | "label" | "manual" | "watchlist"
	>("home");
	const { watchlist, updateWatchlist } = useWatchlist();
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
			setResult(
				t("Barcode received from a link. No product lookup performed."),
			);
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
	const review = {
		terms,
		text: labelText,
		setText: setLabelText,
		onReset: () => {
			setLabelText("");
			setMode("home");
		},
	};
	return (
		<main class={mode === "home" ? "home" : "tool"}>
			{mode === "home" ? (
				<>
					<header>
						<div class="masthead">
							<h1>Ingredient Inspector</h1>
							<select
								aria-label={t("Language")}
								value={language}
								onChange={(event) => {
									const next = event.currentTarget.value;
									if (!isLanguage(next)) return;
									selectLanguage(next);
									setLanguage(next);
									setResult(null);
								}}
							>
								{Object.entries(languages).map(([code, name]) => (
									<option key={code} value={code} lang={code}>
										{name}
									</option>
								))}
							</select>
						</div>
						<img src={kit} alt="" width="336" height="190" />
					</header>
					<h2 class="home-title" tabIndex={-1}>
						{t("Check a label")}
					</h2>
					<p>
						{t("Look for ingredients on your watchlist in food and cosmetics.")}
					</p>
					<nav aria-label={t("Check a label")}>
						<button
							type="button"
							class="primary"
							onClick={() => setMode("label")}
						>
							{t("Photograph ingredients")}
						</button>
						<button type="button" onClick={() => setMode("manual")}>
							{t("Paste or type text")}
						</button>
						<button type="button" onClick={() => setMode("barcode")}>
							{t("Scan a barcode")}
						</button>
						<button
							class="list-link"
							type="button"
							onClick={() => setMode("watchlist")}
						>
							<span>
								{t("My watchlist ({0})", terms.length)}
								<small>
									{terms.slice(0, 3).join(", ") ||
										t("Add ingredients to look for")}
									{terms.length > 3 ? "…" : ""}
								</small>
							</span>
							<span class="edit-link">{t("Edit →")}</span>
						</button>
					</nav>
					<p class="privacy">
						{t("Photos and label text stay on this device.")}
					</p>
				</>
			) : (
				<nav class="tabs" aria-label={t("Tools")}>
					<button type="button" onClick={() => setMode("home")}>
						{t("← Home")}
					</button>
					<button
						type="button"
						aria-pressed={mode === "watchlist"}
						onClick={() => setMode("watchlist")}
					>
						{t("My watchlist ({0})", terms.length)}
					</button>
				</nav>
			)}
			{likelyEmbedded ? (
				<p>
					{t(
						"You may be viewing this page inside another app. Camera access and saved preferences may be limited.",
					)}{" "}
					<a href="#browser-help">{t("Browser help")}</a>
				</p>
			) : (
				(browserIssue || !support.camera || !support.ocr) && (
					<p>
						{t("Having trouble with scanning?")}{" "}
						<a href="#browser-help">{t("Browser help")}</a>
					</p>
				)
			)}
			{mode === "manual" && <ManualEntry {...review} />}
			{mode === "label" && (
				<LabelOcr
					{...review}
					available={support.ocr}
					onBrowserIssue={() => setBrowserIssue(true)}
				/>
			)}
			{mode === "watchlist" && (
				<WatchlistPanel watchlist={watchlist} onChange={updateWatchlist} />
			)}
			{mode === "barcode" && (
				<>
					<CameraScanner
						available={support.camera}
						photoAvailable={support.ocr}
						onBrowserIssue={() => setBrowserIssue(true)}
						onMatch={({ code, format }) => {
							setBarcode(code);
							setResult(
								t(
									"Scanned {0}: {1}. No product lookup performed.",
									format,
									code,
								),
							);
						}}
					/>
					<BarcodeForm
						barcode={barcode}
						setBarcode={setBarcode}
						result={result}
						setResult={setResult}
					/>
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
					? t("Optional online product lookup is available.")
					: t("Online lookup is not enabled yet.")}
			</p>
			{mode !== "home" && (
				<nav class="tabs" aria-label={t("Other ways to check")}>
					<button
						type="button"
						aria-pressed={mode === "barcode"}
						onClick={() => setMode("barcode")}
					>
						{t("Barcode")}
					</button>
					<button
						type="button"
						aria-pressed={mode === "label"}
						onClick={() => setMode("label")}
					>
						{t("Photograph ingredients")}
					</button>
					<button
						type="button"
						aria-pressed={mode === "manual"}
						onClick={() => setMode("manual")}
					>
						{t("Paste or type text")}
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
