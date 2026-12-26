import { copyFile, mkdir } from "node:fs/promises";
import { join } from "node:path";

// All assets originate from dependencies pinned in package-lock.json.
const root = "public/ocr";
await mkdir(join(root, "core"), { recursive: true });
await mkdir(join(root, "lang"), { recursive: true });
await copyFile(
	"node_modules/tesseract.js/dist/worker.min.js",
	join(root, "worker.min.js"),
);
for (const variant of ["lstm", "simd-lstm", "relaxedsimd-lstm"]) {
	const filename = `tesseract-core-${variant}.wasm.js`;
	await copyFile(
		join("node_modules/tesseract.js-core", filename),
		join(root, "core", filename),
	);
}
for (const lang of ["eng", "lit", "pol"]) {
	await copyFile(
		join(
			"node_modules/@tesseract.js-data",
			lang,
			"4.0.0_best_int",
			`${lang}.traineddata.gz`,
		),
		join(root, "lang", `${lang}.traineddata.gz`),
	);
}
