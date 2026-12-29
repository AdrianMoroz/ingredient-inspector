import {
	useCallback,
	useEffect,
	useMemo,
	useRef,
	useState,
} from "preact/hooks";
import { t } from "../i18n";
import { inspectIngredients } from "../watchlist/ingredient-match";
import { PossibleResults } from "../watchlist/ingredient-results";
import { MAX_LABEL_LENGTH } from "../watchlist/watchlist";
import { LabelCrop } from "./label-crop";
import { LabelReview, type ReviewProps } from "./label-review";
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

type Session = {
	worker?: Worker;
	timeout?: number;
	imageAbort?: AbortController;
};

export function LabelOcr({
	available,
	onBrowserIssue,
	...review
}: ReviewProps & {
	available: boolean;
	onBrowserIssue: () => void;
}) {
	const { text, terms, setText } = review;
	const [engine, setEngine] = useState<"tesseract" | "paddle">("tesseract");
	const [language, setLanguage] = useState<OcrLanguage>("eng");
	const [status, setStatus] = useState("");
	const [progress, setProgress] = useState<number | null>(null);
	const [busy, setBusy] = useState(false);
	const [photo, setPhoto] = useState<File | null>(null);
	const [region, setRegion] = useState<CropRegion>(FULL_REGION);
	const [alternate, setAlternate] = useState("");
	const alternateTooLong = alternate.length > MAX_LABEL_LENGTH;
	const alternateResult = useMemo(
		() =>
			alternate && !alternateTooLong
				? inspectIngredients(alternate, terms)
				: null,
		[alternate, alternateTooLong, terms],
	);
	const showAlternate = useMemo(() => {
		if (!alternate) return false;
		if (alternateTooLong || text.length > MAX_LABEL_LENGTH) return true;
		if (!alternateResult) return false;
		const primary = inspectIngredients(text, terms);
		return (
			alternateResult.found.some((term) => !primary.found.includes(term)) ||
			alternateResult.possible.some(
				(match) =>
					!primary.found.includes(match.term) &&
					!primary.possible.some((item) => item.term === match.term),
			)
		);
	}, [alternate, alternateTooLong, alternateResult, text, terms]);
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
				stop(t("Label recognition stopped."));
		};
		const leave = () => {
			if (current.current) stop(t("Label recognition stopped."));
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
			setStatus(t("Choose a JPEG, PNG or WebP image up to 16 MiB."));
			return;
		}
		const session: Session = {};
		current.current = session;
		setText("");
		setAlternate("");
		setBusy(true);
		setProgress(null);
		setStatus(t("Preparing image…"));
		const active = () => current.current === session;
		const fail = () => {
			if (active()) {
				stop(
					engine === "paddle"
						? t(
								"Experimental OCR could not read the image. Select Tesseract and try again, or enter the ingredients manually.",
							)
						: t(
								"Could not read the image. Try another photo or enter the ingredients manually.",
							),
				);
				onBrowserIssue();
			}
		};
		session.timeout = window.setTimeout(() => {
			if (active()) {
				stop(t("Label recognition timed out. Try a smaller, clearer photo."));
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
					? t("Loading experimental local PaddleOCR models…")
					: t("Loading local OCR engine and selected language…"),
			);
			const handleReply = (message: OcrReply) => {
				if (!active()) return;
				if (message.type === "error") {
					fail();
				} else if (message.type === "progress") {
					setStatus(
						message.stage === "recognizing text"
							? t("Recognising text (pass {0} of 2)…", message.pass)
							: t("Preparing local OCR…"),
					);
					setProgress(
						Number.isFinite(message.progress)
							? Math.min(1, Math.max(0, message.progress))
							: null,
					);
				} else {
					setText(message.text);
					setAlternate(
						message.alternate.trim() !== message.text.trim()
							? message.alternate
							: "",
					);
					stop(
						message.text.trim()
							? t(
									"Text recognised. Review and correct it against the packaging.",
								)
							: t("No readable text found. Try a clearer photo."),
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
			setStatus(t("Choose a JPEG, PNG or WebP image up to 16 MiB."));
			return;
		}
		setPhoto(file);
		setText("");
		setRegion(FULL_REGION);
		setStatus(t("Select the ingredients or read the whole photo."));
		setAlternate("");
	}

	return (
		<section aria-label={t("Ingredient label recognition")}>
			<h2 tabIndex={-1}>{t("Frame the list")}</h2>
			<p>
				{t(
					"Photograph the ingredients in sharp focus. Select the list in the photo for a closer reading. The first use downloads the local OCR engine and selected language.",
				)}
			</p>
			{!available && (
				<p>
					{t(
						"Photo recognition is unavailable in this browser. Type or paste ingredients below.",
					)}
				</p>
			)}
			<label htmlFor="ocr-engine">{t("OCR engine")}</label>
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
				<option value="tesseract">{t("Tesseract (standard)")}</option>
				<option value="paddle">{t("PP-OCRv6 Small (experimental)")}</option>
			</select>
			{engine === "paddle" && (
				<p>
					{t(
						"Multilingual model. First use may download around 45 MB of local OCR assets. If it fails, switch back to Tesseract. No photos are uploaded.",
					)}
				</p>
			)}
			<label htmlFor="ocr-language">{t("Label language")}</label>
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
				<option value="eng">{t("English / INCI")}</option>
				<option value="lit">{t("Lithuanian")}</option>
				<option value="pol">{t("Polish")}</option>
			</select>
			<label htmlFor="label-camera">{t("Take a label photo")}</label>
			<input
				id="label-camera"
				type="file"
				accept="image/jpeg,image/png,image/webp"
				capture="environment"
				disabled={busy || !available}
				onChange={onFile}
			/>
			<label htmlFor="label-image">{t("Choose a label image")}</label>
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
							setStatus(t("Selection changed. Read the ingredients again."));
						}}
						disabled={busy}
					/>
					<button
						type="button"
						disabled={busy}
						onClick={() => void recognize(photo, region)}
					>
						{t("Read ingredients from photo")}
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
						{t("Remove photo")}
					</button>
				</>
			)}
			{busy && (
				<button
					type="button"
					onClick={() => stop(t("Label recognition cancelled."))}
				>
					{t("Cancel OCR")}
				</button>
			)}
			{busy && progress !== null && (
				<progress
					aria-label={t("OCR stage progress")}
					value={progress}
					max={1}
				/>
			)}
			<p aria-live="polite">{status}</p>
			<LabelReview {...review} busy={busy}>
				{!busy && alternate && (
					<details open={showAlternate}>
						<summary>
							{t("Second OCR reading (compare against the label)")}
						</summary>
						{alternateTooLong && (
							<p role="alert">
								{t(
									"Second reading exceeds 32,000 characters and was not checked.",
								)}
							</p>
						)}
						{alternateResult && alternateResult.found.length > 0 && (
							<p>
								{t("Watchlist terms in this separate reading:")}{" "}
								{alternateResult.found.join(", ")}
								{t(". Verify against the packaging.")}
							</p>
						)}
						{alternateResult && (
							<PossibleResults
								text={alternateResult.text}
								matches={alternateResult.possible}
							/>
						)}
						<p class="text-evidence">{alternate}</p>
						<button
							type="button"
							onClick={() => {
								setAlternate(text);
								setText(alternate);
							}}
						>
							{t("Use this reading instead")}
						</button>
					</details>
				)}
			</LabelReview>
		</section>
	);
}
