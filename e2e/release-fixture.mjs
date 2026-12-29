import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { createServer } from "node:http";
import { extname, resolve } from "node:path";

export async function startReleaseFixture(directory) {
	const dir = resolve(directory);
	const originalHtml = await readFile(resolve(dir, "index.html"), "utf8");
	const originalWorker = await readFile(resolve(dir, "sw.js"), "utf8");
	const original = JSON.parse(
		await readFile(resolve(dir, "version.json"), "utf8"),
	);
	const next = {
		version:
			original.version === "a".repeat(24) ? "b".repeat(24) : "a".repeat(24),
		commit: null,
	};
	const nextHtml = originalHtml.replace(original.version, next.version);
	const hash = (value) => createHash("sha256").update(value).digest("hex");
	const nextWorker = originalWorker
		.replace(original.version, next.version)
		.replace(hash(originalHtml), hash(nextHtml));
	let deployed = false;
	const mime = {
		".js": "text/javascript",
		".css": "text/css",
		".png": "image/png",
		".svg": "image/svg+xml",
		".webmanifest": "application/manifest+json",
		".json": "application/json",
		".html": "text/html",
		".wasm": "application/wasm",
	};
	const server = createServer(async (req, res) => {
		try {
			const path = new URL(req.url ?? "/", "http://localhost").pathname;
			const file = path === "/" ? "/index.html" : path;
			const target = resolve(dir, `.${file}`);
			if (!target.startsWith(`${dir}/`)) throw new Error("Invalid test path");
			const data =
				file === "/index.html"
					? deployed
						? nextHtml
						: originalHtml
					: file === "/sw.js"
						? deployed
							? nextWorker
							: originalWorker
						: file === "/version.json"
							? JSON.stringify(deployed ? next : original)
							: await readFile(target);
			res.writeHead(200, {
				"Content-Type": mime[extname(file)] ?? "application/octet-stream",
				"Cache-Control": "no-store",
			});
			res.end(data);
		} catch {
			res.writeHead(404);
			res.end();
		}
	});
	await new Promise((done) => server.listen(0, "127.0.0.1", done));
	const address = server.address();
	if (!address || typeof address === "string")
		throw new Error("Missing test server address");
	const url = `http://127.0.0.1:${address.port}/`;
	return {
		url,
		original,
		next,
		deploy: () => {
			deployed = true;
		},
		close: async () => {
			server.closeAllConnections();
			await new Promise((done) => server.close(() => done()));
		},
	};
}
