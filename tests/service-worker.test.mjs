import { createHash, webcrypto } from "node:crypto";
import { describe, expect, it, vi } from "vitest";
import { runServiceWorker } from "../scripts/service-worker.mjs";

const origin = "https://example.test";
const root = `${origin}/app/`;
const prefix = `ingredient-inspector-static-v1:${root}:`;
const files = {
	"index.html": ["<html>app</html>", "text/html"],
	"assets/index.js": ["console.log('app')", "text/javascript"],
	"ocr/lang/eng.traineddata": ["example data", "application/gzip"],
};
const core = ["index.html", "assets/index.js"];
const lazy = ["ocr/lang/eng.traineddata"];
const integrity = Object.fromEntries(
	Object.entries(files).map(([name, [body]]) => [
		name,
		createHash("sha256").update(body).digest("hex"),
	]),
);

function setup(overrides = {}) {
	const events = {};
	const caches = new Map();
	const scope = {
		registration: { scope: root },
		crypto: webcrypto,
		addEventListener: (name, fn) => {
			events[name] = fn;
		},
		clients: {
			claim: vi.fn(async () => {}),
			matchAll: vi.fn(async () => [{ id: "one", url: root }]),
		},
		skipWaiting: vi.fn(async () => {}),
		caches: {
			open: vi.fn(async (name) => {
				if (!caches.has(name)) caches.set(name, new Map());
				const entries = caches.get(name);
				return {
					match: async (url) => entries.get(url)?.clone(),
					put: async (url, response) => {
						entries.set(url, response.clone());
					},
				};
			}),
			keys: async () => [...caches.keys()],
			delete: async (name) => caches.delete(name),
		},
		fetch: vi.fn(async (url) => {
			const path = url.slice(root.length) || "index.html";
			const [body, mime] = overrides[path] ?? files[path];
			const response = new Response(body, {
				headers: { "content-type": mime },
			});
			Object.defineProperty(response, "type", { value: "basic" });
			return response;
		}),
	};
	runServiceWorker(scope, { version: "new", core, lazy, integrity });
	const lifecycle = (name) => {
		let promise;
		events[name]({
			waitUntil: (value) => {
				promise = value;
			},
		});
		return promise;
	};
	const request = (url, options = {}) => {
		let promise;
		events.fetch({
			request: {
				url,
				method: "GET",
				mode: "cors",
				headers: new Headers(),
				...options,
			},
			respondWith: (value) => {
				promise = value;
			},
		});
		return promise;
	};
	const message = (data, source = { id: "one", postMessage: vi.fn() }) => {
		let promise;
		events.message({
			data,
			source,
			waitUntil: (value) => {
				promise = value;
			},
		});
		return { promise, source };
	};
	return { scope, caches, lifecycle, request, message };
}

describe("versioned offline asset cache", () => {
	it("precaches only the app shell and serves it offline without tracking query keys", async () => {
		const { scope, caches, lifecycle, request } = setup();
		await lifecycle("install");
		expect(scope.fetch).toHaveBeenCalledTimes(2);
		expect(scope.fetch).not.toHaveBeenCalledWith(
			`${root}index.html`,
			expect.anything(),
		);
		expect([...caches.get(`${prefix}new`).keys()]).toEqual(
			expect.arrayContaining(
				core.map((path) => (path === "index.html" ? root : root + path)),
			),
		);
		scope.fetch.mockRejectedValue(new Error("offline"));
		const hit = await request(`${root}?tracking=secret`, { mode: "navigate" });
		expect(await hit.text()).toBe(files["index.html"][0]);
		expect(
			[...caches.get(`${prefix}new`).keys()].some((url) => url.includes("?")),
		).toBe(false);
	});
	it("caches a verified lazy file only after first use", async () => {
		const { scope, caches, lifecycle, request } = setup();
		await lifecycle("install");
		const url = root + lazy[0];
		expect(caches.get(`${prefix}new`).has(url)).toBe(false);
		expect(await (await request(url)).text()).toBe("example data");
		expect(caches.get(`${prefix}new`).has(url)).toBe(true);
		scope.fetch.mockRejectedValue(new Error("offline"));
		expect(await (await request(url)).text()).toBe("example data");
	});
	it("never intercepts foreign, non-allowlisted, query, POST or range requests", async () => {
		const { scope, lifecycle, request } = setup();
		await lifecycle("install");
		expect(
			request("https://world.openfoodfacts.org/api/v3/product/123"),
		).toBeUndefined();
		expect(request(`${root}api/private`)).toBeUndefined();
		expect(request(`${root}version.json`)).toBeUndefined();
		expect(request(`${root}assets/index.js?private=1`)).toBeUndefined();
		expect(
			request(`${root}assets/index.js`, { method: "POST" }),
		).toBeUndefined();
		expect(
			request(`${root}assets/index.js`, {
				headers: new Headers({ range: "bytes=0-9" }),
			}),
		).toBeUndefined();
		expect(scope.fetch).toHaveBeenCalledTimes(2);
	});
	it("rejects mixed-version or invalid MIME assets without caching them", async () => {
		for (const value of [
			["different data", "application/gzip"],
			["example data", "text/html"],
		]) {
			const { caches, lifecycle, request } = setup({ [lazy[0]]: value });
			await lifecycle("install");
			await expect(request(root + lazy[0])).rejects.toThrow();
			expect(caches.get(`${prefix}new`).has(root + lazy[0])).toBe(false);
		}
	});
	it("keeps an existing app version on installation failure and cleans only this scope after activation", async () => {
		const failed = setup({ "index.html": ["newer app", "text/html"] });
		failed.caches.set(`${prefix}old`, new Map());
		await expect(failed.lifecycle("install")).rejects.toThrow();
		expect(failed.caches.has(`${prefix}old`)).toBe(true);
		expect(failed.caches.has(`${prefix}new`)).toBe(false);
		const { caches, lifecycle, scope } = setup();
		caches.set(`${prefix}old`, new Map());
		caches.set("other-app", new Map());
		await lifecycle("install");
		await lifecycle("activate");
		expect([...caches.keys()].sort()).toEqual(
			[`${prefix}new`, "other-app"].sort(),
		);
		expect(scope.clients.claim).toHaveBeenCalledOnce();
	});
});

describe("explicit release activation", () => {
	it("activates only the requested version from the sole app window", async () => {
		const { scope, message } = setup();
		await message({ type: "ACTIVATE_UPDATE", version: "new" }).promise;
		expect(scope.skipWaiting).toHaveBeenCalledOnce();
	});
	it("refuses a stale version, unknown source or additional window", async () => {
		const { scope, message } = setup();
		const mismatch = message({ type: "ACTIVATE_UPDATE", version: "old" });
		await mismatch.promise;
		expect(mismatch.source.postMessage).toHaveBeenCalledWith({
			type: "UPDATE_BLOCKED",
			reason: "version-changed",
		});
		await message(
			{ type: "ACTIVATE_UPDATE", version: "new" },
			{ id: "unknown", postMessage: vi.fn() },
		).promise;
		scope.clients.matchAll.mockResolvedValue([
			{ id: "one", url: root },
			{ id: "two", url: root },
		]);
		const blocked = message({ type: "ACTIVATE_UPDATE", version: "new" });
		await blocked.promise;
		expect(blocked.source.postMessage).toHaveBeenCalledWith({
			type: "UPDATE_BLOCKED",
			reason: "other-windows",
		});
		expect(scope.skipWaiting).not.toHaveBeenCalled();
	});
});
