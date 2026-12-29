import { useEffect, useState } from "preact/hooks";
import {
	readWatchlist,
	WATCHLIST_KEY,
	type Watchlist,
	writeWatchlist,
} from "./watchlist";

export function useWatchlist() {
	const [watchlist, setWatchlist] = useState(() =>
		readWatchlist(() => window.localStorage),
	);
	useEffect(() => {
		const sync = (event: StorageEvent) => {
			if (event.key === WATCHLIST_KEY || event.key === null)
				setWatchlist(readWatchlist(() => window.localStorage));
		};
		window.addEventListener("storage", sync);
		return () => window.removeEventListener("storage", sync);
	}, []);
	function updateWatchlist(terms: Watchlist) {
		const saved = writeWatchlist(() => window.localStorage, terms);
		setWatchlist({ terms, status: saved ? "ok" : "unavailable" });
	}
	return { watchlist, updateWatchlist };
}
