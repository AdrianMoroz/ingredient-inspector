// Serialized by the build plugin as a self-contained, classic service worker.
// Keep every dependency inside this function or in the supplied build config.
export function runServiceWorker(scope, config) {
	const root = new URL(scope.registration.scope);
	const prefix = `ingredient-inspector-static-v1:${root.href}:`;
	const cacheName = prefix + config.version;
	// The static host redirects /index.html to /. Fetch the canonical URL, keeping
	// the build-time digest of index.html and refusing all redirects.
	const shell = root.href;
	const assetUrl = (path) =>
		path === "index.html" ? shell : new URL(path, root).href;
	const core = config.core.map(assetUrl);
	const allowed = new Map(
		[...config.core, ...config.lazy].map((path) => [
			assetUrl(path),
			config.integrity[path],
		]),
	);

	function validResponse(response, url) {
		if (
			response.status !== 200 ||
			response.redirected ||
			response.type !== "basic"
		)
			return false;
		const mime = (response.headers.get("content-type") ?? "")
			.split(";")[0]
			.trim()
			.toLowerCase();
		if (url === shell || url.endsWith(".html")) return mime === "text/html";
		if (url.endsWith(".js") || url.endsWith(".mjs"))
			return mime === "text/javascript" || mime === "application/javascript";
		if (url.endsWith(".css")) return mime === "text/css";
		if (url.endsWith(".wasm")) return mime === "application/wasm";
		if (url.endsWith(".png")) return mime === "image/png";
		if (url.endsWith(".svg")) return mime === "image/svg+xml";
		if (url.endsWith(".webmanifest"))
			return (
				mime === "application/manifest+json" || mime === "application/json"
			);
		if (url.endsWith(".onnx")) return mime === "application/octet-stream";
		if (url.endsWith("/ocr/paddle/dictionary.json"))
			return mime === "application/json";
		if (url.endsWith(".traineddata"))
			return [
				"", // Some static servers omit the type for opaque model data.
				"application/gzip",
				"application/x-gzip",
				"application/octet-stream",
			].includes(mime);
		return false;
	}
	async function fetchStatic(url) {
		const response = await scope.fetch(url, {
			method: "GET",
			credentials: "omit",
			redirect: "error",
			cache: "reload",
			referrerPolicy: "no-referrer",
		});
		if (!validResponse(response, url)) throw new Error("Invalid app asset");
		// Deferred assets (notably OCR files) may have stable names. Verify bytes
		// before serving or caching, so an older session cannot mix releases.
		const bytes = await response.clone().arrayBuffer();
		const hash = await scope.crypto.subtle.digest("SHA-256", bytes);
		const hex = Array.from(new Uint8Array(hash), (byte) =>
			byte.toString(16).padStart(2, "0"),
		).join("");
		if (hex !== allowed.get(url)) throw new Error("App asset version mismatch");
		return response;
	}
	scope.addEventListener("install", (event) => {
		event.waitUntil(
			(async () => {
				const cache = await scope.caches.open(cacheName);
				const results = await Promise.allSettled(
					core.map(async (url) => {
						const response = await fetchStatic(url);
						await cache.put(url, response);
					}),
				);
				if (results.some((result) => result.status === "rejected")) {
					await scope.caches.delete(cacheName);
					throw new Error("App shell preparation failed");
				}
				// Do not skipWaiting: an existing session keeps its coherent version.
			})(),
		);
	});
	// Only an explicit request from the sole open app window may activate an
	// update early. Other windows may be scanning or editing unsaved text.
	scope.addEventListener("message", (event) => {
		if (event.data?.type !== "ACTIVATE_UPDATE" || !event.source?.id) return;
		event.waitUntil(
			(async () => {
				const windows = (
					await scope.clients.matchAll({
						type: "window",
						includeUncontrolled: true,
					})
				).filter((client) => client.url.startsWith(root.href));
				if (!windows.some((client) => client.id === event.source.id)) return;
				if (event.data.version !== config.version || windows.length !== 1) {
					event.source.postMessage({
						type: "UPDATE_BLOCKED",
						reason: windows.length !== 1 ? "other-windows" : "version-changed",
					});
					return;
				}
				await scope.skipWaiting();
			})(),
		);
	});
	scope.addEventListener("activate", (event) => {
		event.waitUntil(
			(async () => {
				for (const name of await scope.caches.keys()) {
					if (name.startsWith(prefix) && name !== cacheName)
						await scope.caches.delete(name);
				}
				await scope.clients.claim();
			})(),
		);
	});
	async function staticResponse(url) {
		let cache;
		try {
			cache = await scope.caches.open(cacheName);
			const hit = await cache.match(url);
			if (hit) return hit;
		} catch {
			/* Storage can be blocked or full; fall through to network. */
		}
		const response = await fetchStatic(url);
		if (cache) {
			try {
				await cache.put(url, response.clone());
			} catch {
				/* Usable online even if storage quota is exhausted. */
			}
		}
		return response;
	}
	scope.addEventListener("fetch", (event) => {
		const request = event.request;
		if (request.method !== "GET" || request.headers.has("range")) return;
		const url = new URL(request.url);
		if (url.origin !== root.origin) return;
		if (
			request.mode === "navigate" &&
			(url.pathname === root.pathname ||
				url.pathname === new URL("index.html", root).pathname)
		) {
			// The initial navigation may contain tracking parameters; never store them.
			event.respondWith(staticResponse(shell));
			return;
		}
		if (url.search || url.hash || !allowed.has(url.href)) return;
		event.respondWith(staticResponse(url.href));
	});
}
