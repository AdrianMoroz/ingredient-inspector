import { createHash } from "node:crypto";
import { readdir, readFile, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { runServiceWorker } from "./service-worker.mjs";

async function filesUnder(dir, prefix) {
	const files = [];
	for (const entry of await readdir(join(dir, prefix), {
		withFileTypes: true,
	})) {
		const path = `${prefix}/${entry.name}`;
		if (entry.isDirectory()) files.push(...(await filesUnder(dir, path)));
		else if (entry.isFile()) files.push(path);
	}
	return files.sort();
}

export async function buildServiceWorker(dir) {
	const assets = await filesUnder(dir, "assets");
	const ocr = await filesUnder(dir, "ocr");
	const icons = await filesUnder(dir, "icons");
	// The only allowed files are known build outputs and explicitly prepared static assets.
	const lazy = [
		...assets.filter((path) =>
			/(?:\/[^/]+\.worker-[^/]+\.js$|\.wasm$)/.test(path),
		),
		...ocr,
	].sort();
	const core = [
		"index.html",
		"manifest.webmanifest",
		...icons,
		...assets.filter((path) => !lazy.includes(path)),
	].sort();
	if (
		!lazy.some((path) => path.includes("decoder.worker-")) ||
		!lazy.some((path) => path.includes("ocr.worker-")) ||
		!lazy.some((path) => path.includes("paddle.worker-")) ||
		!lazy.some((path) => path.endsWith(".wasm"))
	)
		throw new Error("Expected deferred worker assets are missing");
	const source = runServiceWorker.toString();
	const digest = createHash("sha256").update(source);
	// Cached responses retain CSP and other headers; rotate when policy changes.
	digest.update(await readFile(join(dir, "_headers")));
	const integrity = {};
	for (const path of [...core, ...lazy]) {
		const bytes = await readFile(join(dir, path));
		integrity[path] = createHash("sha256").update(bytes).digest("hex");
		digest.update(path).update("\0").update(integrity[path]).update("\0");
	}
	// Include the commit in the release identity when available, while retaining
	// a content-derived ID even for local or repeated builds.
	const commit = /^[a-f0-9]{40}$/.test(process.env.GITHUB_SHA ?? "")
		? process.env.GITHUB_SHA
		: null;
	digest.update(commit ?? "");
	const version = digest.digest("hex").slice(0, 24);
	const html = await readFile(join(dir, "index.html"), "utf8");
	const stamped = html.replace(
		"</head>",
		`<meta name="app-build" content="${version}" /></head>`,
	);
	if (stamped === html) throw new Error("Missing HTML head for build identity");
	await writeFile(join(dir, "index.html"), stamped);
	integrity["index.html"] = createHash("sha256").update(stamped).digest("hex");
	// This deliberately stays outside the service worker cache allowlist.
	await writeFile(
		join(dir, "version.json"),
		`${JSON.stringify({ version, commit })}\n`,
	);
	const config = {
		version,
		core,
		lazy,
		integrity,
	};
	await writeFile(
		join(dir, "sw.js"),
		`(${source})(self, ${JSON.stringify(config)});\n`,
	);
	return config;
}

export function pwaBuildPlugin() {
	let output;
	return {
		name: "ingredient-inspector-pwa",
		apply: "build",
		configResolved(config) {
			output = resolve(config.root, config.build.outDir);
		},
		async closeBundle() {
			await buildServiceWorker(output);
		},
	};
}
