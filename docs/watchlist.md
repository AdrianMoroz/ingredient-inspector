# Local watchlist and literal matching

The minimal watchlist supports adding and removing arbitrary ingredient terms and resetting the list. It accepts up to 50 terms (100 characters each). Add alternate names and translations as separate entries; automatic aliases, edit/disable controls, trace classification and file import/export are later work.

The versioned storage record contains terms only. It is local to the browser origin and profile; it is not encrypted. Storage access and writes can fail, so an in-memory watchlist remains usable with an explicit warning. Malformed or unknown-version records are not silently overwritten: reset is required. Clearing a list removes its storage key, not unrelated data.

Matching is case-insensitive, uses Unicode NFC and letter/number/mark boundaries, and tolerates whitespace between words. It treats punctuation literally and highlights actual text spans, including overlapping terms. It does not equate chemical names, strip accents, stem words, infer synonyms or translate between languages. For example, geraniol does not automatically match geraniolas. The word boundary can also match a name inside a hyphen-separated phrase; this is text evidence, not chemical identification.

Inspection is bounded to the initial 32,000 characters, with a warning when the source is longer. No match is not proof of absence. OCR may miss text or ingredients, and the same ingredient can have other names. No claims are made about allergy safety, trace content or product suitability.

Label text remains temporarily in page memory while changing modes, allowing edits to the watchlist without re-entering the label. It is never intentionally persisted or uploaded. The tests verify persistence, malformed records, blocked storage, literal handling, Unicode, evidence spans, and the absence of third-party requests in the manual flow.

In-app browsers such as those launched by messaging apps may use separate storage and restrict camera, file capture, workers or PWA installation. Session-only operation is a fallback when storage is denied, not proof of full WebView compatibility. Test on real iOS and Android devices; use browser capability checks and provide instructions to open in a regular browser when needed.
