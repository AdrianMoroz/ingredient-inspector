import { useCallback, useEffect, useRef, useState } from "preact/hooks";
import { inspectIngredients } from "./ingredient-match";
import { IngredientResults } from "./ingredient-results";
import { LabelCrop } from "./label-crop";
import {
	type CropRegion,
	FULL_REGION,
	isSupportedImage,
	prepareOcrImage,
} from "./ocr-image";
import {
	OCR_LANGUAGES,
	type OcrLanguage,
	type OcrReply,
	type OcrRequest,
} from "./ocr-protocol";
import { MAX_LABEL_LENGTH } from "./watchlist";

type Session = {
	worker?: Worker;
	timeout?: number;
	imageAbort?: AbortController;
};

export function LabelOcr({
	manual,
	onReset,
	terms,
	available,
	onBrowserIssue,
	text,
	setText,
}: {
	manual: boolean;
	onReset: () => void;
	terms: readonly string[];
	available: boolean;
	onBrowserIssue: () => void;
	text: string;
	setText: (text: string) => void;
}) {
	const [engine, setEngine] = useState<"tesseract" | "paddle">("tesseract");
	const [language, setLanguage] = useState<OcrLanguage>("eng");
	const [status, setStatus] = useState("");
	const [progress, setProgress] = useState<number | null>(null);
	const [busy, setBusy] = useState(false);
	const [photo, setPhoto] = useState<File | null>(null);
	const [region, setRegion] = useState<CropRegion>(FULL_REGION);
	const [alternate, setAlternate] = useState("");
	const alternateMatches = inspectIngredients(alternate, terms).found;
	const current = useRef<Session | null>(null);

	const release = useCallback(() => {
		const session = current.current;
		current.current = null;
		if (session?.timeout !== undefined) window.clearTimeout(session.timeout);
		session?.worker?.terminate();
		session?.imageAbort?.abort();
	}, []);

	const stop = useCallback(
		(message: string) => {
			release();
			setBusy(false);
			setProgress(null);
			setStatus(message);
		},
		[release],
	);

	useEffect(() => {
		const pause = () => {
			if (document.hidden && current.current)
				stop("Label recognition stopped.");
		};
		const leave = () => {
			if (current.current) stop("Label recognition stopped.");
		};
		document.addEventListener("visibilitychange", pause);
		window.addEventListener("pagehide", leave);
		return () => {
			document.removeEventListener("visibilitychange", pause);
			window.removeEventListener("pagehide", leave);
			release();
		};
	}, [release, stop]);

	async function recognize(file: File, selected: CropRegion) {
		if (!available || current.current) return;
		if (!isSupportedImage(file)) {
			setStatus("Choose a JPEG, PNG or WebP image up to 16 MiB.");
			return;
		}
		const session: Session = {};
		current.current = session;
		setText("");
		setAlternate("");
		setBusy(true);
		setProgress(null);
		setStatus("Preparing image…");
		const active = () => current.current === session;
		const fail = () => {
			if (active()) {
				stop(
					engine === "paddle"
						? "Experimental OCR could not read the image. Select Tesseract and try again, or enter the ingredients manually."
						: "Could not read the image. Try another photo or enter the ingredients manually.",
				);
				onBrowserIssue();
			}
		};
		session.timeout = window.setTimeout(() => {
			if (active()) {
				stop("Label recognition timed out. Try a smaller, clearer photo.");
				onBrowserIssue();
			}
		}, 150000);
		try {
			session.imageAbort = new AbortController();
			const images = await prepareOcrImage(
				file,
				selected,
				session.imageAbort.signal,
			);
			if (!active()) return;
			setStatus(
				engine === "paddle"
					? "Loading experimental local PaddleOCR models…"
					: "Loading local OCR engine and selected language…",
			);
			const handleReply = (message: OcrReply) => {
				if (!active()) return;
				if (message.type === "error") {
					fail();
				} else if (message.type === "progress") {
					setStatus(
						message.stage === "recognizing text"
							? `Recognising text (pass ${message.pass} of 2)…`
							: "Preparing local OCR…",
					);
					setProgress(
						Number.isFinite(message.progress)
							? Math.min(1, Math.max(0, message.progress))
							: null,
					);
				} else {
					setText(message.text.slice(0, MAX_LABEL_LENGTH));
					setAlternate(
						message.alternate.trim() !== message.text.trim()
							? message.alternate.slice(0, MAX_LABEL_LENGTH)
							: "",
					);
					stop(
						message.text.trim()
							? "Text recognised. Review and correct it against the packaging."
							: "No readable text found. Try a clearer photo.",
					);
				}
			};
			const assetBase = new URL(
				"ocr/",
				new URL(import.meta.env.BASE_URL, window.location.href),
			).href;
			const request: OcrRequest = { ...images, language, assetBase };
			const worker =
				engine === "paddle"
					? new Worker(new URL("./paddle.worker.ts", import.meta.url), {
							type: "module",
						})
					: new Worker(new URL("./ocr.worker.ts", import.meta.url), {
							type: "module",
						});
			session.worker = worker;
			worker.onmessage = (event: MessageEvent<OcrReply>) =>
				handleReply(event.data);
			worker.onerror = fail;
			worker.onmessageerror = fail;
			worker.postMessage(request);
		} catch {
			fail();
		}
	}

	function onFile(event: Event) {
		const input = event.currentTarget as HTMLInputElement;
		const file = input.files?.[0];
		input.value = "";
		if (!file || current.current) return;
		if (!isSupportedImage(file)) {
			setStatus("Choose a JPEG, PNG or WebP image up to 16 MiB.");
			return;
		}
		setPhoto(file);
		setText("");
		setRegion(FULL_REGION);
		setStatus("Select the ingredients or read the whole photo.");
		setAlternate("");
	}

	return (
		<section aria-label="Ingredient label recognition">
			<h2 tabIndex={-1}>{manual ? "Enter ingredients" : "Frame the list"}</h2>
			{manual ? (
				<p>
					Paste the full ingredient list or type it exactly as it appears on the
					package.
				</p>
			) : (
				<>
					<p>
						Photograph the ingredients in sharp focus. Select the list in the
						photo for a closer reading. The first use downloads the local OCR
						engine and selected language.
					</p>
					{!available && (
						<p>
							Photo recognition is unavailable in this browser. Type or paste
							ingredients below.
						</p>
					)}
					<label htmlFor="ocr-engine">OCR engine</label>
					<select
						id="ocr-engine"
						value={engine}
						disabled={busy || !available}
						onChange={(event) => {
							setEngine(
								event.currentTarget.value === "paddle" ? "paddle" : "tesseract",
							);
						}}
					>
						<option value="tesseract">Tesseract (standard)</option>
						<option value="paddle">PP-OCRv6 Small (experimental)</option>
					</select>
					{engine === "paddle" && (
						<p>
							Multilingual model. First use may download around 45 MB of local
							OCR assets. If it fails, switch back to Tesseract. No photos are
							uploaded.
						</p>
					)}
					<label htmlFor="ocr-language">Label language</label>
					<select
						id="ocr-language"
						value={language}
						disabled={busy || !available || engine === "paddle"}
						onChange={(event) => {
							const selected = OCR_LANGUAGES.find(
								(item) => item === event.currentTarget.value,
							);
							if (selected) setLanguage(selected);
						}}
					>
						<option value="eng">English / INCI</option>
						<option value="lit">Lithuanian</option>
						<option value="pol">Polish</option>
					</select>
					<label htmlFor="label-camera">Take a label photo</label>
					<input
						id="label-camera"
						type="file"
						accept="image/jpeg,image/png,image/webp"
						capture="environment"
						disabled={busy || !available}
						onChange={onFile}
					/>
					<label htmlFor="label-image">Choose a label image</label>
					<input
						id="label-image"
						type="file"
						accept="image/jpeg,image/png,image/webp"
						disabled={busy || !available}
						onChange={onFile}
					/>
					{photo && (
						<>
							<LabelCrop
								file={photo}
								region={region}
								setRegion={(next) => {
									setRegion(next);
									setText("");
									setAlternate("");
									setStatus("Selection changed. Read the ingredients again.");
								}}
								disabled={busy}
							/>
							<button
								type="button"
								disabled={busy}
								onClick={() => void recognize(photo, region)}
							>
								Read ingredients from photo
							</button>
							<button
								type="button"
								disabled={busy}
								onClick={() => {
									setPhoto(null);
									setRegion(FULL_REGION);
									setStatus("");
								}}
							>
								Remove photo
							</button>
						</>
					)}
					{busy && (
						<button
							type="button"
							onClick={() => stop("Label recognition cancelled.")}
						>
							Cancel OCR
						</button>
					)}
					{busy && progress !== null && (
						<progress
							aria-label="OCR stage progress"
							value={progress}
							max={1}
						/>
					)}
					<p aria-live="polite">{status}</p>
				</>
			)}
			<label htmlFor="ingredient-text">Ingredient text (review and edit)</label>
			<textarea
				id="ingredient-text"
				rows={8}
				maxLength={MAX_LABEL_LENGTH}
				disabled={busy}
				value={text}
				onInput={(event) => setText(event.currentTarget.value)}
			/>
			{!busy && (
				<>
					<p class="checking">
						Checking {terms.length} watchlist{" "}
						{terms.length === 1 ? "term" : "terms"}
						<br />
						{terms.join(", ") || "Add ingredients in My watchlist."}
					</p>
					<button
						type="button"
						class="primary"
						disabled={!text.trim()}
						onClick={() => document.getElementById("inspection")?.focus()}
					>
						Check ingredients
					</button>
					<div id="inspection" tabIndex={-1}>
						<IngredientResults text={text} terms={terms} />
					</div>
				</>
			)}
			{!busy && alternate && (
				<details
					open={alternateMatches.some(
						(term) => !inspectIngredients(text, terms).found.includes(term),
					)}
				>
					<summary>Second OCR reading (compare against the label)</summary>
					{alternateMatches.length > 0 && (
						<p>
							Watchlist terms in this separate reading:{" "}
							{alternateMatches.join(", ")}. Verify against the packaging.
						</p>
					)}
					<p class="text-evidence">{alternate}</p>
					<button
						type="button"
						onClick={() => {
							setAlternate(text);
							setText(alternate);
						}}
					>
						Use this reading instead
					</button>
				</details>
			)}
			{!busy && text && (
				<button type="button" onClick={onReset}>
					Check another label
				</button>
			)}
		</section>
	);
}
