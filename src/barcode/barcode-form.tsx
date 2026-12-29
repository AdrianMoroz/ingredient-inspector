import { expandUpce, isValidGtin } from "./barcode";

export function BarcodeForm({
	barcode,
	setBarcode,
	result,
	setResult,
}: {
	barcode: string;
	setBarcode: (code: string) => void;
	result: string | null;
	setResult: (value: string | null) => void;
}) {
	return (
		<>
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
		</>
	);
}
