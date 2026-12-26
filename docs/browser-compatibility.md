# In-app browser compatibility

Links to the static app may open inside a messaging or social app rather than the system browser. Embedded views can restrict camera access, workers, WebAssembly, file selection, local storage and installation; they may use a separate browser profile. The website cannot guarantee the host application's privacy behavior or force it to open the system browser.

## Prototype behavior

- Feature checks run locally before enabling live scanning and photo OCR. No camera permission request, engine download or storage probe is triggered by the checks.
- A best-effort Messenger/Facebook/Instagram user-agent hint opens a help panel. The hint is never used to gate functionality, identify a user, log data or make a network request. Unknown in-app browsers and ordinary browsers can use the same help panel.
- Missing APIs disable only the affected scanning or recognition flow. Permission denial, stalled camera permission (30-second deadline), decoder failure and OCR failure reveal browser help. Existing camera cleanup also stops late-arriving tracks.
- Manual barcode entry and editable ingredient text remain available. Denied watchlist storage uses the existing in-memory fallback; successful local storage is not a guarantee of persistence or sharing with the regular browser.
- If createImageBitmap is unavailable, the selected image can be decoded using an HTML image element and a local blob URL, which is revoked when done or cancelled. No remote image fetch is involved. Both paths retain the existing file size and normalized image bounds.
- Instructions describe the host app's menu or copying the page URL into a regular browser. The copy operation is deliberate, uses no third-party redirect or app-specific URI scheme, strips query and fragment parameters, and offers a selectable address if clipboard permission is denied.
- Detection of API presence does not establish that the APIs will actually work. Existing runtime failure handlers remain necessary, including nested worker support. A manifest and service worker are included in production builds; installation and offline functionality depend on browser support.

## Acceptance checklist

Run the following on current iOS Safari and Android Chrome, and in Messenger's embedded view on both devices. Repeat with Instagram or another embedded view if available. Use a deployed HTTPS test origin; desktop simulation is not an adequate substitute.

1. Open a shared link, including a tracking query. Verify that browser help is accessible and copying the link omits the query and fragment.
2. Check that the host menu's external browser option, if available, opens the same site. Ensure instructions remain useful where the menu option is missing. Manually paste the clean link if clipboard access is denied.
3. Add a watchlist term, reload, and compare the regular-browser and embedded-browser profiles. No automatic transfer or persistence guarantee is expected.
4. Try live barcode scanning, permission denial, cancellation and switching views. If camera permission never resolves, verify the timeout and stop any late stream.
5. Try camera file capture and existing photo OCR with representative ingredients, including English, Lithuanian and Polish. If any worker, decode or file picker fails, confirm that manual input still works.
6. Verify that manual text is not persisted and the watchlist is not transmitted; check network requests against the expected application origin.
7. Test home-screen installation and reopening in the system browser, following the [PWA checklist](pwa.md). Do not promise embedded-view installation.

Automated tests simulate missing APIs, a recognizable embedded-browser user agent, clipboard failure, permission denial, manual inspection, and the fallback image decoder using real OCR. Actual device behavior remains unverified until this checklist is run.
