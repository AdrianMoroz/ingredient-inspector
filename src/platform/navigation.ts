import { useLayoutEffect, useRef, useState } from "preact/hooks";
import { parseBarcodeHandoff } from "../barcode/barcode-handoff";

const screens = ["home", "barcode", "label", "manual", "watchlist"] as const;
type Screen = (typeof screens)[number];
type Entry = { inspectorScreen: Screen; depth: number };

function isEntry(state: unknown): state is Entry {
	if (!state || typeof state !== "object") return false;
	const { inspectorScreen, depth } = state as Entry;
	return (
		screens.includes(inspectorScreen) &&
		Number.isSafeInteger(depth) &&
		depth >= 0
	);
}

// Keep the draft, camera data and barcode out of both the URL and history.state.
export function useNavigation(onBarcode: (code: string) => void) {
	const current = useRef<Entry>({ inspectorScreen: "home", depth: 0 });
	const [mode, show] = useState<Screen>("home");

	function visit(entry: Entry) {
		current.current = entry;
		show(entry.inspectorScreen);
	}

	function navigate(next: Screen) {
		const { inspectorScreen, depth } = current.current;
		if (next === inspectorScreen) return;
		if (next === "home") {
			// Some browsers evict old entries during a long session.
			if (depth >= history.length) {
				const home: Entry = { inspectorScreen: "home", depth: 0 };
				history.replaceState(home, "", location.pathname + location.search);
				visit(home);
				return;
			}
			// Unwind to this app's starting entry. Back from Home should leave normally.
			if (depth > 0) history.go(-depth);
			return;
		}
		const entry = { inspectorScreen: next, depth: depth + 1 };
		history.pushState(entry, "", location.pathname + location.search);
		visit(entry);
	}

	useLayoutEffect(() => {
		const cleanPath = location.pathname + location.search;
		const initial = parseBarcodeHandoff(location.hash);
		history.replaceState(
			current.current,
			"",
			initial ? cleanPath : location.href,
		);
		if (initial) {
			onBarcode(initial);
			navigate("barcode");
		}
		function restore(event: PopStateEvent) {
			if (isEntry(event.state)) visit(event.state);
		}
		function fragment() {
			// A same-document anchor already created a browser entry. Reuse it.
			if (isEntry(history.state)) return;
			const code = parseBarcodeHandoff(location.hash);
			const entry: Entry = {
				inspectorScreen: code ? "barcode" : current.current.inspectorScreen,
				depth: current.current.depth + 1,
			};
			history.replaceState(entry, "", code ? cleanPath : location.href);
			if (code) onBarcode(code);
			visit(entry);
		}
		window.addEventListener("popstate", restore);
		window.addEventListener("hashchange", fragment);
		return () => {
			window.removeEventListener("popstate", restore);
			window.removeEventListener("hashchange", fragment);
		};
	}, [onBarcode]);
	return { mode, navigate };
}
