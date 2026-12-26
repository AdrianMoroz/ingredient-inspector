import { render } from "preact";
import { useState } from "preact/hooks";
import { isValidGtin } from "./barcode";
import { CameraScanner } from "./camera-scanner";
import "./style.css";

function App() {
	const [barcode, setBarcode] = useState("");
	const [result, setResult] = useState<string | null>(null);
	return (
		<main>
			<p class="eyebrow">Development prototype</p>
			<h1>Ingredient Inspector</h1>
			<p>
				This experiment reads retail barcodes locally. Product lookup and OCR
				are not available yet.
			</p>
			<CameraScanner
				onMatch={({ code, format }) => {
					setBarcode(code);
					setResult(`Scanned ${format}: ${code}. No product lookup performed.`);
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
		</main>
	);
}

const root = document.getElementById("app");
if (!root) throw new Error("Missing application root");
render(<App />, root);
