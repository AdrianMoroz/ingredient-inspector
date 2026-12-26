import { readFile } from "node:fs/promises";
import { resolve } from "node:path";

// Apply the exact checked-in Workers Static Assets header rules to the lookup-enabled test fixture.
// Only these simple path patterns are supported; fail on unknown syntax.
export function parseStaticHeaders(source) {
	const rules = [];
	let rule;
	for (const raw of source.split(/\r?\n/)) {
		const line = raw.trim();
		if (!line || line.startsWith("#")) continue;
		if (!/^\s/.test(raw)) {
			if (!/^\/(?:[a-zA-Z0-9._/-]*\*?|)$/.test(line))
				throw new Error("Unsupported static asset path pattern");
			rule = { path: line, headers: [] };
			rules.push(rule);
		} else {
			if (!rule) throw new Error("Unexpected header before rule");
			const detach = /^! ([A-Za-z0-9-]+)$/.exec(line);
			const header = /^([A-Za-z0-9-]+): (.+)$/.exec(line);
			if (detach) rule.headers.push([detach[1], null]);
			else if (header) rule.headers.push([header[1], header[2]]);
			else throw new Error("Invalid static asset header");
		}
	}
	// Workers processes patterns in UTF-8 byte order (these patterns are ASCII).
	// Reject duplicate blocks, which this small preview parser does not merge.
	if (new Set(rules.map(({ path }) => path)).size !== rules.length)
		throw new Error("Duplicate static asset header rule");
	return rules.sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0));
}

export function previewHeaders(rules, path) {
	const headers = new Map();
	for (const rule of rules) {
		const matches = rule.path.endsWith("*")
			? path.startsWith(rule.path.slice(0, -1))
			: path === rule.path;
		if (!matches) continue;
		for (const [name, value] of rule.headers) {
			const key = name.toLowerCase();
			if (value === null) headers.delete(key);
			else
				headers.set(
					key,
					headers.has(key) ? `${headers.get(key)}, ${value}` : value,
				);
		}
	}
	return Object.fromEntries(headers);
}

export function staticPreviewPlugin() {
	return {
		name: "ingredient-inspector-static-preview",
		async configurePreviewServer(server) {
			const output = resolve(server.config.root, server.config.build.outDir);
			const rules = parseStaticHeaders(
				await readFile(resolve(output, "_headers"), "utf8"),
			);
			server.middlewares.use((request, response, next) => {
				const url = new URL(request.url ?? "/", "http://localhost");
				// Match Workers Static Assets canonical HTML routing.
				if (url.pathname === "/index.html") {
					response.statusCode = 307;
					response.setHeader("Location", `/${url.search}`);
					response.end();
					return;
				}
				// Vite's normal static handler sets MIME and cache headers itself.
				// Apply the static-host overrides immediately before the headers are sent.
				const writeHead = response.writeHead;
				response.writeHead = function (
					status,
					reasonOrHeaders,
					explicitHeaders,
				) {
					const reason =
						typeof reasonOrHeaders === "string" ? reasonOrHeaders : undefined;
					const supplied =
						reason === undefined ? reasonOrHeaders : explicitHeaders;
					// Static middleware may provide headers directly to writeHead.
					// Move them into the normal header map before applying overrides.
					if (Array.isArray(supplied)) {
						for (let i = 0; i < supplied.length; i += 2)
							response.appendHeader(supplied[i], supplied[i + 1]);
					} else if (supplied) {
						for (const [name, value] of Object.entries(supplied))
							response.setHeader(name, value);
					}
					const headers = previewHeaders(rules, url.pathname);
					// The lookup-enabled test fixture uses mocked provider endpoints.
					// Production stays same-origin only.
					if (process.env.VITE_PRODUCT_LOOKUP_ENABLED === "true") {
						headers["content-security-policy"] = headers[
							"content-security-policy"
						].replace(
							"connect-src 'self'",
							"connect-src 'self' https://world.openbeautyfacts.org https://world.openfoodfacts.org",
						);
					}
					for (const [name, value] of Object.entries(headers))
						response.setHeader(name, value);
					return reason === undefined
						? writeHead.call(this, status)
						: writeHead.call(this, status, reason);
				};
				next();
			});
		},
	};
}
