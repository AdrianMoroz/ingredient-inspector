/** Validate the length, numeric characters and GS1 check digit of a GTIN. */
export function isValidGtin(value: string): boolean {
	if (!/^(?:[0-9]{8}|[0-9]{12}|[0-9]{13}|[0-9]{14})$/.test(value)) {
		return false;
	}
	const digits = Array.from(value, Number);
	const checkDigit = digits.pop();
	let sum = 0;
	for (let index = digits.length - 1; index >= 0; index--) {
		sum += digits[index] * ((digits.length - 1 - index) % 2 === 0 ? 3 : 1);
	}
	return (10 - (sum % 10)) % 10 === checkDigit;
}

/** Enforce symbology-specific lengths rather than assuming any numeric code is valid. */
export function isValidRetailBarcode(code: string, format: string): boolean {
	const length =
		format === "EAN13"
			? 13
			: format === "EAN8"
				? 8
				: format === "UPCA"
					? 12
					: 0;
	return code.length === length && isValidGtin(code);
}

/** UPC-E has eight printed digits but is not GTIN-8. Expand before validation. */
export function expandUpce(code: string): string | null {
	if (!/^[01][0-9]{7}$/.test(code)) return null;
	const [system, a, b, c, d, e, last, check] = code;
	let expanded: string;
	if (last === "0" || last === "1" || last === "2")
		expanded = `${system}${a}${b}${last}0000${c}${d}${e}${check}`;
	else if (last === "3")
		expanded = `${system}${a}${b}${c}00000${d}${e}${check}`;
	else if (last === "4")
		expanded = `${system}${a}${b}${c}${d}00000${e}${check}`;
	else expanded = `${system}${a}${b}${c}${d}${e}0000${last}${check}`;
	return isValidGtin(expanded) ? expanded : null;
}
