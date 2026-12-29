import { useEffect, useRef, useState } from "preact/hooks";
import { t } from "../i18n";
import { fetchRelease, type Release } from "./app-version";

type InstallPrompt = Event & {
	prompt: () => Promise<unknown>;
	userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
};
type OfflineStatus = "checking" | "ready" | "unavailable";
type Freshness = "checking" | "verified" | "unknown";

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
	const [build] = useState(
		() =>
			document.querySelector<HTMLMetaElement>('meta[name="app-build"]')
				?.content ?? "",
	);
	const [freshness, setFreshness] = useState<Freshness>("checking");
	const [release, setRelease] = useState<Release | null>(null);
	const [updating, setUpdating] = useState(false);
	const [controlled, setControlled] = useState(() => {
		try {
			return Boolean(navigator.serviceWorker?.controller);
		} catch {
			return false;
		}
	});
	const [updateMessage, setUpdateMessage] = useState("");
	const checkRef = useRef<() => void>(() => {});
	const activateRef = useRef<() => void>(() => {});
	const latestRef = useRef<Release | null>(null);

	useEffect(() => {
		let active = true;
		let registration: ServiceWorkerRegistration | undefined;
		let observedWorker: ServiceWorker | null = null;
		let request: AbortController | null = null;
		let activationTimer: number | undefined;
		let activating = false;
		let lastCheck = 0;
		const base = new URL(import.meta.env.BASE_URL, window.location.href);
		const check = async () => {
			if (!active || request || !build) return;
			if (!navigator.onLine) {
				setFreshness("unknown");
				return;
			}
			lastCheck = Date.now();
			setFreshness("checking");
			const controller = new AbortController();
			request = controller;
			const timeout = window.setTimeout(() => controller.abort(), 8000);
			// A browser may still be installing a previous release. Refresh the
			// registration independently of the uncached release metadata check.
			void registration?.update().catch(() => {});
			try {
				const latest = await fetchRelease(base, controller.signal);
				if (!active || request !== controller) return;
				if (controller.signal.aborted)
					throw new Error("Version check timed out");
				latestRef.current = latest;
				setRelease(latest);
				setFreshness("verified");
			} catch {
				if (active && request === controller) setFreshness("unknown");
			} finally {
				window.clearTimeout(timeout);
				if (request === controller) request = null;
			}
		};
		checkRef.current = () => {
			setUpdateMessage("");
			void check();
		};
		const resume = () => {
			if (
				document.visibilityState === "visible" &&
				Date.now() - lastCheck > 30000
			)
				void check();
		};
		const finishActivation = (message: string) => {
			window.clearTimeout(activationTimer);
			activating = false;
			setUpdating(false);
			setUpdateMessage(message);
		};
		const controllerChanged = () => {
			updateStatus();
			if (activating) window.location.reload();
		};
		const workerMessage = (event: MessageEvent) => {
			if (
				!activating ||
				event.source !== registration?.waiting ||
				event.data?.type !== "UPDATE_BLOCKED"
			)
				return;
			finishActivation(
				event.data.reason === "other-windows"
					? t(
							"Close other Ingredient Inspector tabs or windows, then try again.",
						)
					: t("A different release is available. Check for updates again."),
			);
		};
		activateRef.current = () => {
			const latest = latestRef.current;
			if (!latest || !navigator.onLine || activating) return;
			if (!navigator.serviceWorker?.controller) {
				window.location.reload();
				return;
			}
			const waiting = registration?.waiting;
			if (!waiting) {
				setUpdateMessage(
					t("The update is not ready yet. Check for updates again shortly."),
				);
				void check();
				return;
			}
			activating = true;
			setUpdating(true);
			setUpdateMessage("");
			activationTimer = window.setTimeout(
				() =>
					finishActivation(
						t(
							"Update could not be activated. Close all app windows and reopen.",
						),
					),
				15000,
			);
			try {
				waiting.postMessage({
					type: "ACTIVATE_UPDATE",
					version: latest.version,
				});
			} catch {
				finishActivation(
					t("Update could not be activated. Check for updates again."),
				);
			}
		};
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
		const connection = () => {
			setOnline(navigator.onLine);
			if (navigator.onLine) void check();
			else {
				request?.abort();
				request = null;
				setFreshness("unknown");
			}
		};
		window.addEventListener("beforeinstallprompt", handlePrompt);
		window.addEventListener("appinstalled", handleInstalled);
		window.addEventListener("offline", connection);
		window.addEventListener("online", connection);
		standalone.addEventListener?.("change", displayChange);
		document.addEventListener("visibilitychange", resume);
		window.addEventListener("focus", resume);
		const interval = window.setInterval(resume, 300000);

		const updateStatus = () => {
			if (!active) return;
			const hasController = Boolean(navigator.serviceWorker.controller);
			setControlled(hasController);
			if (hasController) setOfflineStatus("ready");
			setUpdate(Boolean(registration?.waiting && hasController));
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
					controllerChanged,
				);
				navigator.serviceWorker.addEventListener("message", workerMessage);
				const reg = await navigator.serviceWorker.register(
					new URL("sw.js", base),
					{ updateViaCache: "none" },
				);
				if (!active) return;
				registration = reg;
				reg.addEventListener("updatefound", updateFound);
				updateFound();
				void reg.update().catch(() => {});
			} catch {
				if (active) setOfflineStatus("unavailable");
			}
		}
		void register();
		void check();
		return () => {
			active = false;
			request?.abort();
			window.clearTimeout(activationTimer);
			window.clearInterval(interval);
			document.removeEventListener("visibilitychange", resume);
			window.removeEventListener("focus", resume);
			window.removeEventListener("beforeinstallprompt", handlePrompt);
			window.removeEventListener("appinstalled", handleInstalled);
			window.removeEventListener("offline", connection);
			window.removeEventListener("online", connection);
			standalone.removeEventListener?.("change", displayChange);
			try {
				navigator.serviceWorker?.removeEventListener(
					"controllerchange",
					controllerChanged,
				);
				navigator.serviceWorker?.removeEventListener("message", workerMessage);
			} catch {
				/* Restricted browser. */
			}
			registration?.removeEventListener("updatefound", updateFound);
			observedWorker?.removeEventListener("statechange", updateStatus);
		};
	}, [build]);

	async function install() {
		if (!prompt) return;
		const event = prompt;
		setPrompt(null);
		try {
			await event.prompt();
			const choice = await event.userChoice;
			if (choice.outcome === "accepted")
				setMessage(t("Installation accepted by the browser."));
		} catch {
			setMessage(
				t("Use your browser’s installation or home-screen menu instead."),
			);
		}
	}

	const newer =
		freshness === "verified" && release !== null && release.version !== build;
	return (
		<aside
			class="pwa-controls"
			aria-label={t("App installation and offline use")}
		>
			{!online && (
				<p>{t("You are offline. Online product lookup is unavailable.")}</p>
			)}
			{offlineStatus === "ready" && <p>{t("Basic offline access ready.")}</p>}
			{offlineStatus === "checking" && (
				<p>{t("Preparing basic offline access…")}</p>
			)}
			{build && (
				<div>
					<p>
						{t("Current build:")}{" "}
						<code title={build}>{build.slice(0, 12)}</code>
					</p>
					<p role="status">
						{!online || freshness === "unknown"
							? t("Latest version could not be verified.")
							: freshness === "checking"
								? t("Checking for updates…")
								: newer
									? t(
											"New build available: {0}.",
											release?.version.slice(0, 12),
										)
									: t("Up to date at last check.")}
					</p>
					{newer && controlled && !update && (
						<p>
							{t(
								"Preparing update. If this persists, close all app windows and reopen.",
							)}
						</p>
					)}
					{newer && (update || !controlled) && online && (
						<>
							<p>
								{t(
									"Finish your scan or edits first. Updating reloads the app; your saved watchlist is kept.",
								)}
							</p>
							<button
								type="button"
								disabled={updating}
								onClick={() => activateRef.current()}
							>
								{updating ? t("Updating…") : t("Update now")}
							</button>
						</>
					)}
					<button
						type="button"
						disabled={!online || freshness === "checking" || updating}
						onClick={() => checkRef.current()}
					>
						{t("Check for updates")}
					</button>
					{updateMessage && <p role="status">{updateMessage}</p>}
				</div>
			)}
			{update && !newer && (
				<p>
					{t(
						"An app update is waiting. Check for updates or close all app windows and reopen when convenient.",
					)}
				</p>
			)}
			{prompt && !installed && (
				<button type="button" onClick={install}>
					{t("Install app")}
				</button>
			)}
			{message && <p aria-live="polite">{message}</p>}
			<details>
				<summary>{t("Install and use offline")}</summary>
				{!installed && (
					<p>
						{t(
							"Installation is optional. In a regular browser, use its Install app or Add to Home Screen option if available. On iOS, look in Safari’s Share menu. In-app browsers may not offer this.",
						)}
					</p>
				)}
				{offlineStatus === "unavailable" && (
					<p>
						{t(
							"Offline preparation is unavailable in this browser or development build. Continue online, or open the production site in a regular browser.",
						)}
					</p>
				)}
				<p>
					{t(
						"Manual ingredient inspection and the locally saved watchlist can work offline after the app has prepared its basic files. Use barcode scanning and each OCR language online first to download their larger files; the browser may clear cached files later. Product database lookups always need internet access.",
					)}
				</p>
			</details>
		</aside>
	);
}
