import { useState } from "preact/hooks";
import { cleanPageLink } from "./browser-support";

export function BrowserHelp({
	likelyEmbedded,
	issue,
}: {
	likelyEmbedded: boolean;
	issue: boolean;
}) {
	const [copyMessage, setCopyMessage] = useState("");
	const link = cleanPageLink(window.location.href);

	async function copyLink() {
		try {
			await navigator.clipboard.writeText(link);
			setCopyMessage("Link copied.");
		} catch {
			setCopyMessage("Copy the address manually from the field below.");
		}
	}

	return (
		<aside
			id="browser-help"
			class="browser-help"
			aria-label="Browser compatibility"
		>
			<details open={likelyEmbedded || issue}>
				<summary>Open in your regular browser</summary>
				<p>
					If this page opened inside Messenger or another app, look in its menu
					for an option to open the page in your browser. The option varies by
					app and device.
				</p>
				<p>
					If it is not available, copy this link and paste it into Safari,
					Chrome or your preferred browser. The new browser may not share your
					saved watchlist.
				</p>
				<label htmlFor="browser-link">Page link</label>
				<input
					id="browser-link"
					value={link}
					readOnly
					onFocus={(event) => event.currentTarget.select()}
				/>
				<button type="button" onClick={copyLink}>
					Copy page link
				</button>
				<p aria-live="polite">{copyMessage}</p>
				<p>
					Manual ingredient entry and matching work without camera access. The
					app cannot control the privacy or permissions of the app hosting this
					view.
				</p>
			</details>
		</aside>
	);
}
