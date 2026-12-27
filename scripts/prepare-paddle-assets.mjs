import { createHash } from "node:crypto";
import { copyFile, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { load } from "js-yaml";

// Official PP-OCRv6 Small archives, verified against the models benchmarked locally.
// Fetch only at build time; a changed upstream archive fails closed.
const source =
	"https://paddle-model-ecology.bj.bcebos.com/paddlex/official_inference_model/paddle3.0.0/";
const root = "public/ocr/paddle";
const models = [
	{
		name: "det",
		size: 9891840,
		sha: "d218f6fbf0f1c23d2161bd6ac7f5eaa6104fa89955c09290497e31008e2618e4",
	},
	{
		name: "rec",
		size: 21319680,
		sha: "d267ab077a44a0eedb1ea8f8c542d263f211de8e9d7a029bf9fcfff7e5a88fb1",
	},
];
const verified = (bytes, model) =>
	bytes.length === model.size &&
	createHash("sha256").update(bytes).digest("hex") === model.sha;
const cache = "node_modules/.cache/ingredient-inspector";
await mkdir(cache, { recursive: true });
await rm(root, { recursive: true, force: true });
await mkdir(root, { recursive: true });

// The two hash-pinned archives only contain model data and configuration.
// Extract known entries by basename without writing any archive paths to disk.
function extract(bytes, filename) {
	for (let offset = 0; offset + 512 <= bytes.length; ) {
		const name = bytes.toString("utf8", offset, offset + 100).split("\0")[0];
		if (!name) break;
		const size = Number.parseInt(
			bytes
				.toString("ascii", offset + 124, offset + 136)
				.replace(/\0/g, "")
				.trim(),
			8,
		);
		if (
			!Number.isSafeInteger(size) ||
			size < 0 ||
			offset + 512 + size > bytes.length
		)
			throw new Error("Invalid model archive");
		if (name.endsWith(`/${filename}`))
			return bytes.subarray(offset + 512, offset + 512 + size);
		offset += 512 + Math.ceil(size / 512) * 512;
	}
	throw new Error(`Missing ${filename} in verified archive`);
}
for (const model of models) {
	const path = join(cache, `${model.name}.tar`);
	let bytes = await readFile(path).catch(() => null);
	if (!bytes || !verified(bytes, model)) {
		const response = await fetch(
			`${source}PP-OCRv6_small_${model.name}_onnx_infer.tar`,
			{ redirect: "error", signal: AbortSignal.timeout(120000) },
		);
		if (!response.ok || !response.body)
			throw new Error(`Could not download Paddle model ${model.name}`);
		const chunks = [];
		let size = 0;
		for await (const chunk of response.body) {
			size += chunk.length;
			if (size > model.size)
				throw new Error("Paddle model exceeds expected size");
			chunks.push(chunk);
		}
		bytes = Buffer.concat(chunks);
		if (!verified(bytes, model))
			throw new Error(`Paddle model ${model.name} checksum mismatch`);
		await writeFile(path, bytes);
	}
	await writeFile(
		join(root, `${model.name}.onnx`),
		extract(bytes, "inference.onnx"),
	);
	if (model.name === "rec") {
		const config = load(extract(bytes, "inference.yml").toString("utf8"));
		const chars = config.PostProcess.character_dict;
		if (
			!Array.isArray(chars) ||
			chars.length !== 18708 ||
			chars.some((char) => typeof char !== "string")
		)
			throw new Error(`Unexpected recognition dictionary (${chars.length})`);
		await writeFile(
			join(root, "dictionary.json"),
			JSON.stringify(["", ...chars, " "]),
		);
	}
}
// CPU-only ONNX Runtime Web. Explicit same-origin files; no CDN fallback.
const runtime = join(root, "runtime");
await mkdir(runtime, { recursive: true });
for (const ext of ["mjs", "wasm"]) {
	const name = `ort-wasm-simd-threaded.${ext}`;
	await copyFile(
		join("node_modules/onnxruntime-web/dist", name),
		join(runtime, name),
	);
}
