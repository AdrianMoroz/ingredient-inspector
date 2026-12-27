export type Release = { version: string; commit: string | null };

export function parseRelease(value: unknown): Release {
	if (!value || typeof value !== "object") throw new Error("Invalid release");
	const version = Reflect.get(value, "version");
	const commit = Reflect.get(value, "commit");
	if (
		typeof version !== "string" ||
		!/^[a-f0-9]{24}$/.test(version) ||
		(commit !== null &&
			(typeof commit !== "string" || !/^[a-f0-9]{40}$/.test(commit)))
	)
		throw new Error("Invalid release");
	return { version, commit };
}

export async function fetchRelease(base: URL, signal: AbortSignal) {
	const response = await fetch(new URL("version.json", base), {
		cache: "no-store",
		credentials: "omit",
		redirect: "error",
		referrerPolicy: "no-referrer",
		signal,
	});
	if (
		!response.ok ||
		!response.headers.get("content-type")?.startsWith("application/json")
	)
		throw new Error("Version check failed");
	return parseRelease(await response.json());
}
