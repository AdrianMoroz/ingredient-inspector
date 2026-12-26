import { useEffect, useState } from "preact/hooks";

type InstallPrompt = Event & {
	prompt: () => Promise<unknown>;
	userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
};
type OfflineStatus = "checking" | "ready" | "unavailable";

export function PwaControls() {
	const [prompt, setPrompt] = useState<InstallPrompt | null>(null);
	const [installed, setInstalled] = useState(
		() =>
			window.matchMedia("(display-mode: standalone)").matches ||
			Reflect.get(navigator, "standalone") === true,
	);
	const [offlineStatus, setOfflineStatus] = useState<OfflineStatus>("checking");
	const [update, setUpdate] = useState(false);
	const [online, setOnline] = useState(navigator.onLine);
	const [message, setMessage] = useState("");

	useEffect(() => {
		let active = true;
		let registration: ServiceWorkerRegistration | undefined;
		let observedWorker: ServiceWorker | null = null;
		const standalone = window.matchMedia("(display-mode: standalone)");
		const displayChange = () =>
			setInstalled(
				standalone.matches || Reflect.get(navigator, "standalone") === true,
			);
		const handlePrompt = (event: Event) => {
			event.preventDefault();
			setPrompt(event as InstallPrompt);
		};
		const handleInstalled = () => {
			setPrompt(null);
			setInstalled(true);
			setMessage("");
		};
		const connection = () => setOnline(navigator.onLine);
		window.addEventListener("beforeinstallprompt", handlePrompt);
		window.addEventListener("appinstalled", handleInstalled);
		window.addEventListener("offline", connection);
		window.addEventListener("online", connection);
		standalone.addEventListener?.("change", displayChange);

		const updateStatus = () => {
			if (!active) return;
			if (navigator.serviceWorker.controller) setOfflineStatus("ready");
			if (registration?.waiting && navigator.serviceWorker.controller)
				setUpdate(true);
			if (
				observedWorker?.state === "redundant" &&
				!navigator.serviceWorker.controller
			)
				setOfflineStatus("unavailable");
		};
		const updateFound = () => {
			observedWorker?.removeEventListener("statechange", updateStatus);
			observedWorker = registration?.installing ?? null;
			observedWorker?.addEventListener("statechange", updateStatus);
			updateStatus();
		};
		async function register() {
			try {
				if (
					!import.meta.env.PROD ||
					!window.isSecureContext ||
					!navigator.serviceWorker
				) {
					setOfflineStatus("unavailable");
					return;
				}
				navigator.serviceWorker.addEventListener(
					"controllerchange",
					updateStatus,
				);
				const base = new URL(import.meta.env.BASE_URL, window.location.href);
				const reg = await navigator.serviceWorker.register(
					new URL("sw.js", base),
					{ updateViaCache: "none" },
				);
				if (!active) return;
				registration = reg;
				reg.addEventListener("updatefound", updateFound);
				updateFound();
			} catch {
				if (active) setOfflineStatus("unavailable");
			}
		}
		void register();
		return () => {
			active = false;
			window.removeEventListener("beforeinstallprompt", handlePrompt);
			window.removeEventListener("appinstalled", handleInstalled);
			window.removeEventListener("offline", connection);
			window.removeEventListener("online", connection);
			standalone.removeEventListener?.("change", displayChange);
			try {
				navigator.serviceWorker?.removeEventListener(
					"controllerchange",
					updateStatus,
				);
			} catch {
				/* Restricted browser. */
			}
			registration?.removeEventListener("updatefound", updateFound);
			observedWorker?.removeEventListener("statechange", updateStatus);
		};
	}, []);

	async function install() {
		if (!prompt) return;
		const event = prompt;
		setPrompt(null);
		try {
			await event.prompt();
			const choice = await event.userChoice;
			if (choice.outcome === "accepted")
				setMessage("Installation accepted by the browser.");
		} catch {
			setMessage(
				"Use your browser’s installation or home-screen menu instead.",
			);
		}
	}

	return (
		<aside class="pwa-controls" aria-label="App installation and offline use">
			{!online && <p>You are offline. Online product lookup is unavailable.</p>}
			{offlineStatus === "ready" && <p>Basic offline access ready.</p>}
			{offlineStatus === "checking" && <p>Preparing basic offline access…</p>}
			{update && (
				<p>
					An app update is ready. Close all open Ingredient Inspector tabs and
					windows, then reopen when convenient.
				</p>
			)}
			{prompt && !installed && (
				<button type="button" onClick={install}>
					Install app
				</button>
			)}
			{message && <p aria-live="polite">{message}</p>}
			<details>
				<summary>Install and use offline</summary>
				{!installed && (
					<p>
						Installation is optional. In a regular browser, use its Install app
						or Add to Home Screen option if available. On iOS, look in Safari’s
						Share menu. In-app browsers may not offer this.
					</p>
				)}
				{offlineStatus === "unavailable" && (
					<p>
						Offline preparation is unavailable in this browser or development
						build. Continue online, or open the production site in a regular
						browser.
					</p>
				)}
				<p>
					Manual ingredient inspection and the locally saved watchlist can work
					offline after the app has prepared its basic files. Use barcode
					scanning and each OCR language online first to download their larger
					files; the browser may clear cached files later. Product database
					lookups always need internet access.
				</p>
			</details>
		</aside>
	);
}
