import { render } from "preact";
import { useState } from "preact/hooks";
import { isValidGtin } from "./barcode";
import { CameraScanner } from "./camera-scanner";
import { LabelOcr } from "./label-ocr";
import "./style.css";

function App() {
	const [mode, setMode] = useState<"barcode" | "label">("barcode");
	const [barcode, setBarcode] = useState("");
	const [result, setResult] = useState<string | null>(null);
	return (
		<main>
			<p class="eyebrow">Development prototype</p>
			<h1>Ingredient Inspector</h1>
			<p>
				This experiment reads retail barcodes and ingredient labels locally.
				Product lookup and watchlists are not available yet.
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
			</nav>
			{mode === "label" ? (
				<LabelOcr />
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
