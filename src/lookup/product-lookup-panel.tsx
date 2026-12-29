import { useEffect, useRef, useState } from "preact/hooks";
import { isValidGtin } from "../barcode/barcode";
import { t } from "../i18n";
import { IngredientResults } from "../watchlist/ingredient-results";
import {
	LookupError,
	type LookupResult,
	lookupBudget,
	lookupProduct,
	PROVIDERS,
	type Provider,
} from "./product-lookup";

type Session = { controller: AbortController; timer: number };

export function ProductLookupPanel({
	barcode,
	provider,
	setProvider,
	terms,
	enabled,
	onManual,
	onLookup,
}: {
	barcode: string;
	provider: Provider;
	setProvider: (provider: Provider) => void;
	terms: readonly string[];
	enabled: boolean;
	onManual: () => void;
	onLookup: () => void;
}) {
	const [result, setResult] = useState<LookupResult | null>(null);
	const [busy, setBusy] = useState(false);
	const [message, setMessage] = useState("");
	const session = useRef<Session | null>(null);
	function cancel() {
		const active = session.current;
		session.current = null;
		if (active) {
			window.clearTimeout(active.timer);
			active.controller.abort();
		}
	}
	useEffect(() => {
		const hide = () => {
			if (session.current) {
				cancel();
				setBusy(false);
				setMessage(t("Lookup cancelled."));
			}
		};
		const visibility = () => {
			if (document.hidden) hide();
		};
		window.addEventListener("pagehide", hide);
		document.addEventListener("visibilitychange", visibility);
		return () => {
			cancel();
			window.removeEventListener("pagehide", hide);
			document.removeEventListener("visibilitychange", visibility);
		};
	}, []);

	async function lookup() {
		if (!enabled || session.current || !isValidGtin(barcode)) return;
		if (!lookupBudget.reserve(performance.now())) {
			setMessage(t("Please wait before another lookup."));
			return;
		}
		onLookup();
		setResult(null);
		setMessage(t("Looking up product…"));
		setBusy(true);
		const controller = new AbortController();
		const active: Session = {
			controller,
			timer: window.setTimeout(() => {
				if (session.current === active) {
					cancel();
					lookupBudget.pause(performance.now(), 60000);
					setBusy(false);
					setMessage(t("Lookup timed out. Use label OCR or try later."));
				}
			}, 15000),
		};
		session.current = active;
		try {
			const found = await lookupProduct(provider, barcode, controller.signal);
			if (session.current !== active) return;
			setResult(found);
			setMessage(
				found.kind === "not-found"
					? t("No record found in the selected database.")
					: found.kind === "wrong-type"
						? t(
								"The barcode belongs to a different product category in the database. Change product type and try again.",
							)
						: "",
			);
		} catch (error) {
			if (session.current !== active) return;
			if (error instanceof LookupError && error.kind === "rate-limit") {
				lookupBudget.pause(performance.now(), 60000);
				setMessage(
					t(
						"The provider is busy or rate-limiting requests. Wait at least a minute or use the label instead.",
					),
				);
			} else {
				lookupBudget.pause(performance.now(), 60000);
				setMessage(
					t(
						"Could not retrieve a valid record. The provider or browser may be unavailable. Try later or use the label.",
					),
				);
			}
		} finally {
			if (session.current === active) {
				cancel();
				setBusy(false);
			}
		}
	}

	if (!enabled)
		return (
			<section aria-label={t("Product lookup alternatives")}>
				<p>
					{t(
						"Online product lookup is disabled in this build pending provider approval. You can still inspect an ingredient label.",
					)}
				</p>
				{isValidGtin(barcode) && (
					<>
						<p>
							{t(
								"Open the barcode on an external database website. That site may use cookies; this app does not send your watchlist.",
							)}
						</p>
						<ul>
							<li>
								<a
									href={`${PROVIDERS.beauty.origin}/product/${barcode}`}
									target="_blank"
									rel="noopener noreferrer"
								>
									Open Beauty Facts
								</a>
							</li>
							<li>
								<a
									href={`${PROVIDERS.food.origin}/product/${barcode}`}
									target="_blank"
									rel="noopener noreferrer"
								>
									Open Food Facts
								</a>
							</li>
						</ul>
					</>
				)}
				<button type="button" onClick={onManual}>
					{t("Check the physical label instead")}
				</button>
			</section>
		);

	const product = result?.kind === "found" ? result.product : null;
	const source = PROVIDERS[provider];
	return (
		<section aria-label={t("Online product lookup")}>
			<h2>{t("Find product")}</h2>
			<p>
				{t(
					"Only the barcode, app identification and ordinary network metadata are sent to the selected database. Your watchlist and label text stay on this device.",
				)}
			</p>
			<label htmlFor="product-provider">{t("Product type")}</label>
			<select
				id="product-provider"
				value={provider}
				disabled={busy}
				onChange={(event) => {
					const selected = event.currentTarget.value;
					if (selected === "beauty" || selected === "food")
						setProvider(selected);
				}}
			>
				<option value="beauty">{t("Cosmetics — Open Beauty Facts")}</option>
				<option value="food">{t("Food — Open Food Facts")}</option>
			</select>
			<button
				type="button"
				disabled={busy || !isValidGtin(barcode)}
				onClick={lookup}
			>
				{t("Look up barcode")}
			</button>
			{busy && (
				<button
					type="button"
					onClick={() => {
						cancel();
						setBusy(false);
						setMessage(t("Lookup cancelled."));
					}}
				>
					{t("Cancel lookup")}
				</button>
			)}
			<p aria-live="polite">{message}</p>
			{product && (
				<div>
					<h3>{product.name ?? t("Unnamed product")}</h3>
					{product.brands && <p>{product.brands}</p>}
					{product.quantity && <p>{product.quantity}</p>}
					<p>
						{t("Barcode:")} {product.code}
					</p>
					<p>
						{t("Source:")}{" "}
						<a
							href={`${source.origin}/product/${product.code}`}
							target="_blank"
							rel="noopener noreferrer"
						>
							{source.name}
						</a>{" "}
						—{" "}
						<a
							href="https://opendatacommons.org/licenses/odbl/1-0/"
							target="_blank"
							rel="noopener noreferrer"
						>
							ODbL
						</a>
						{t(". Record last modified:")} {product.modified ?? t("Unknown")}
						{t(". This is not a formulation or verification date.")}
					</p>
					<p>
						{t(
							"Community-maintained data can be incomplete, incorrect or outdated. Confirm the product variant and current packaging.",
						)}
					</p>
					{product.labels.length === 0 && (
						<p>
							{t(
								"Insufficient information — no supported ingredient text in this record.",
							)}
						</p>
					)}
					{product.labels.map((label) => (
						<div key={label.label}>
							<h4>
								{t("Ingredient text —")} {label.label}
							</h4>
							<IngredientResults text={label.text} terms={terms} />
						</div>
					))}
					{product.traces ? (
						<div>
							<h4>{t("Database-reported trace information")}</h4>
							<IngredientResults text={product.traces} terms={terms} />
						</div>
					) : (
						<p>
							{t(
								"No usable trace text available. This does not establish absence of traces.",
							)}
						</p>
					)}
				</div>
			)}
			{(result || message) && !busy && (
				<button type="button" onClick={onManual}>
					{t("Check the physical label instead")}
				</button>
			)}
		</section>
	);
}
