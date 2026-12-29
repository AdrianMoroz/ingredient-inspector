import { useCallback, useEffect, useRef, useState } from "preact/hooks";
import { isSupportedImage, prepareImage } from "../labels/ocr-image";
import type { DecoderReply, ScanMatch } from "./scanner-protocol";

type Phase = "idle" | "starting" | "scanning" | "photo";
type CameraCapabilities = MediaTrackCapabilities & {
	focusMode?: string[];
	torch?: boolean;
	zoom?: { min: number; max: number; step: number };
};
type CameraControls = MediaTrackConstraintSet & {
	focusMode?: string;
	torch?: boolean;
	zoom?: number;
};
type Session = {
	stream?: MediaStream;
	worker?: Worker;
	timer?: number;
	imageAbort?: AbortController;
};

export function CameraScanner({
	onMatch,
	available,
	photoAvailable,
	onBrowserIssue,
}: {
	onMatch: (match: ScanMatch) => void;
	available: boolean;
	photoAvailable: boolean;
	onBrowserIssue: () => void;
}) {
	const [phase, setPhase] = useState<Phase>("idle");
	const [message, setMessage] = useState("");
	const [candidates, setCandidates] = useState<ScanMatch[]>([]);
	const [nativeSupported, setNativeSupported] = useState<boolean | null>(null);
	const [cameras, setCameras] = useState<MediaDeviceInfo[]>([]);
	const [selectedCamera, setSelectedCamera] = useState("");
	const [cameraLabel, setCameraLabel] = useState("");
	const [zoom, setZoom] = useState<{
		min: number;
		max: number;
		step: number;
		value: number;
	} | null>(null);
	const [cameraControlPending, setCameraControlPending] = useState(false);
	const [canRefocus, setCanRefocus] = useState(false);
	const [torchSupported, setTorchSupported] = useState(false);
	const [torchOn, setTorchOn] = useState(false);
	const [torchPending, setTorchPending] = useState(false);
	const video = useRef<HTMLVideoElement>(null);
	const current = useRef<Session | null>(null);

	const release = useCallback(() => {
		const session = current.current;
		current.current = null;
		if (session?.timer !== undefined) window.clearTimeout(session.timer);
		session?.worker?.terminate();
		session?.imageAbort?.abort();
		session?.stream?.getTracks().forEach((track) => {
			track.stop();
		});
		if (video.current) {
			video.current.pause();
			video.current.srcObject = null;
		}
	}, []);

	const stop = useCallback(
		(reason: string) => {
			release();
			setPhase("idle");
			setTorchSupported(false);
			setTorchOn(false);
			setTorchPending(false);
			setZoom(null);
			setCanRefocus(false);
			setCameraControlPending(false);
			setMessage(reason);
		},
		[release],
	);

	useEffect(() => {
		const hide = () => {
			if (current.current) stop("Scanning stopped. Start again to resume.");
		};
		const visibility = () => {
			if (document.hidden) hide();
		};
		document.addEventListener("visibilitychange", visibility);
		window.addEventListener("pagehide", hide);
		return () => {
			document.removeEventListener("visibilitychange", visibility);
			window.removeEventListener("pagehide", hide);
			release();
		};
	}, [release, stop]);

	async function start(deviceId = selectedCamera) {
		if (current.current) return;
		if (!available || !navigator.mediaDevices?.getUserMedia) {
			setMessage(
				"Camera unavailable. Use manual barcode entry. Camera access requires HTTPS or localhost.",
			);
			return;
		}
		const session: Session = {};
		current.current = session;
		setCandidates([]);
		setNativeSupported(null);
		setCameraLabel("");
		setPhase("starting");
		setMessage("Requesting rear camera…");
		const active = () => current.current === session;
		const fail = (reason: string) => {
			if (active()) {
				stop(reason);
				onBrowserIssue();
			}
		};

		try {
			session.timer = window.setTimeout(
				() =>
					fail(
						"Camera permission request timed out. Use manual barcode entry.",
					),
				30000,
			);
			const stream = await navigator.mediaDevices.getUserMedia({
				audio: false,
				video: {
					...(deviceId
						? { deviceId: { exact: deviceId } }
						: { facingMode: { ideal: "environment" } }),
					width: { ideal: 1920 },
					height: { ideal: 1080 },
				},
			});
			if (!active()) {
				stream.getTracks().forEach((track) => {
					track.stop();
				});
				return;
			}
			window.clearTimeout(session.timer);
			session.stream = stream;
			// These controls are optional and browser/device-specific. A failed
			// autofocus request must not prevent ordinary barcode scanning.
			const track = stream.getVideoTracks()[0];
			setCameraLabel(track?.label ?? "");
			try {
				void navigator.mediaDevices
					.enumerateDevices?.()
					.then((devices) => {
						if (!active()) return;
						const inputs = devices.filter(
							(item) => item.kind === "videoinput" && item.deviceId,
						);
						setCameras(inputs);
						const id = track?.getSettings?.().deviceId;
						setSelectedCamera(
							inputs.some((item) => item.deviceId === id)
								? (id ?? "")
								: deviceId,
						);
					})
					.catch(() => undefined);
			} catch {
				// Camera switching is optional.
			}
			try {
				const capabilities = track?.getCapabilities?.() as
					| CameraCapabilities
					| undefined;
				setTorchSupported(capabilities?.torch === true);
				setCanRefocus(
					capabilities?.focusMode?.includes("single-shot") === true,
				);
				const range = capabilities?.zoom;
				if (
					range &&
					Number.isFinite(range.min) &&
					Number.isFinite(range.max) &&
					range.max > range.min
				) {
					const currentZoom = (
						track.getSettings() as MediaTrackSettings & { zoom?: number }
					).zoom;
					setZoom({
						min: range.min,
						max: range.max,
						step: range.step > 0 ? range.step : 0.1,
						value: currentZoom ?? range.min,
					});
				}
				if (capabilities?.focusMode?.includes("continuous")) {
					const focus: CameraControls = { focusMode: "continuous" };
					void track
						.applyConstraints({ advanced: [focus] })
						.catch(() => undefined);
				}
			} catch {
				// Continue with the device's default settings.
			}
			for (const track of stream.getVideoTracks()) {
				track.addEventListener(
					"ended",
					() => fail("Camera disconnected. Try again or enter the barcode."),
					{ once: true },
				);
			}
			const element = video.current;
			if (!element || stream.getVideoTracks().length === 0)
				throw new Error("Camera unavailable");
			element.srcObject = stream;
			session.timer = window.setTimeout(
				() => fail("Camera preview timed out. Try again or enter the barcode."),
				15000,
			);
			await element.play();
			if (!active()) return;
			window.clearTimeout(session.timer);

			setMessage("Loading local barcode decoder…");
			const worker = new Worker(
				new URL("./decoder.worker.ts", import.meta.url),
				{ type: "module" },
			);
			session.worker = worker;
			const canvas = document.createElement("canvas");
			const ctx = canvas.getContext("2d", { willReadFrequently: true });
			if (!ctx) throw new Error("Canvas unavailable");

			// Only one frame in flight. Alternate the full frame with a native-
			// resolution centre region after misses to preserve tiny barcode bars.
			let attempts = 0;
			function schedule() {
				if (active()) session.timer = window.setTimeout(capture, 150);
			}
			function capture() {
				if (!active() || !element || !ctx) return;
				if (
					element.readyState < 2 ||
					!element.videoWidth ||
					!element.videoHeight
				) {
					schedule();
					return;
				}
				try {
					const crop = attempts % 2 === 1;
					const sourceWidth = crop
						? Math.round(element.videoWidth * 0.85)
						: element.videoWidth;
					const sourceHeight = crop
						? Math.round(element.videoHeight * 0.6)
						: element.videoHeight;
					const x = Math.floor((element.videoWidth - sourceWidth) / 2);
					const y = Math.floor((element.videoHeight - sourceHeight) / 2);
					const scale = Math.min(1, 1920 / Math.max(sourceWidth, sourceHeight));
					const width = Math.max(1, Math.round(sourceWidth * scale));
					const height = Math.max(1, Math.round(sourceHeight * scale));
					if (canvas.width !== width || canvas.height !== height) {
						canvas.width = width;
						canvas.height = height;
					}
					ctx.drawImage(
						element,
						x,
						y,
						sourceWidth,
						sourceHeight,
						0,
						0,
						width,
						height,
					);
					const frame = ctx.getImageData(0, 0, width, height);
					worker.postMessage(frame, [frame.data.buffer]);
					session.timer = window.setTimeout(
						() => fail("Decoder timed out. Try again or enter the barcode."),
						15000,
					);
				} catch {
					fail(
						"Couldn't read the camera frame. Try again or enter the barcode.",
					);
				}
			}
			worker.onmessage = (event: MessageEvent<DecoderReply>) => {
				if (!active()) return;
				if (session.timer !== undefined) window.clearTimeout(session.timer);
				const reply = event.data;
				if (reply.type === "error") {
					fail(
						"Barcode decoder failed to load or read a frame. Try again or enter the barcode.",
					);
				} else if (reply.type === "ready") {
					setPhase("scanning");
					setNativeSupported(reply.native);
					setMessage(
						"Centre one barcode, including its blank margins. Hold steady until sharp.",
					);
					schedule();
				} else if (reply.matches.length === 1) {
					stop("Camera stopped after scan.");
					onMatch(reply.matches[0]);
				} else {
					// When the full frame contains multiple valid codes, do not
					// narrow it and silently choose one.
					if (reply.matches.length > 1) {
						attempts = 0;
						setMessage(
							"Multiple barcodes in view. Show only the one you want.",
						);
					} else {
						attempts++;
						if (attempts === 8)
							setMessage(
								"No barcode detected yet. Move slightly further away, improve lighting, or try a photo.",
							);
					}
					schedule();
				}
			};
			worker.onerror = () =>
				fail("Barcode decoder unavailable. Try again or enter the barcode.");
			worker.onmessageerror = () =>
				fail("Barcode decoder error. Try again or enter the barcode.");
			session.timer = window.setTimeout(
				() => fail("Decoder timed out. Try again or enter the barcode."),
				30000,
			);
		} catch (error) {
			const denied =
				error instanceof DOMException && error.name === "NotAllowedError";
			fail(
				denied
					? "Camera permission denied. Use manual barcode entry."
					: "Couldn't start camera. Try again or enter the barcode.",
			);
		}
	}

	async function toggleTorch() {
		const session = current.current;
		const track = session?.stream?.getVideoTracks()[0];
		if (!session || !track || !torchSupported || torchPending) return;
		setTorchPending(true);
		try {
			const controls: CameraControls = { torch: !torchOn };
			await track.applyConstraints({ advanced: [controls] });
			if (current.current === session) setTorchOn(!torchOn);
		} catch {
			if (current.current === session)
				setMessage("Flashlight unavailable. Try better lighting or a photo.");
		} finally {
			if (current.current === session) setTorchPending(false);
		}
	}

	async function updateCameraControl(
		controls: CameraControls,
		after: () => void,
	) {
		const session = current.current;
		const track = session?.stream?.getVideoTracks()[0];
		if (!session || !track || cameraControlPending || torchPending) return;
		setCameraControlPending(true);
		try {
			await track.applyConstraints({ advanced: [controls] });
			if (current.current === session) after();
		} catch {
			if (current.current === session)
				setMessage("The camera did not accept that control.");
		} finally {
			if (current.current === session) setCameraControlPending(false);
		}
	}

	async function scanPhoto(file: File) {
		if (!photoAvailable || current.current) return;
		if (!isSupportedImage(file)) {
			setMessage("Choose a JPEG, PNG or WebP image up to 16 MiB.");
			return;
		}
		const session: Session = { imageAbort: new AbortController() };
		current.current = session;
		setCandidates([]);
		setNativeSupported(null);
		setPhase("photo");
		setMessage("Preparing barcode photo locally…");
		const active = () => current.current === session;
		const fail = () => {
			if (active())
				stop(
					"Could not read the photo. Try a clearer image or enter the barcode manually.",
				);
		};
		session.timer = window.setTimeout(fail, 45000);
		try {
			const image = await prepareImage(file, session.imageAbort?.signal, 3600);
			if (!active()) return;
			setMessage("Reading barcode photo locally…");
			const worker = new Worker(
				new URL("./decoder.worker.ts", import.meta.url),
				{ type: "module" },
			);
			session.worker = worker;
			worker.onmessage = (event: MessageEvent<DecoderReply>) => {
				if (!active()) return;
				const reply = event.data;
				if (reply.type === "ready") {
					setNativeSupported(reply.native);
					worker.postMessage(image);
				} else if (reply.type === "error") {
					fail();
				} else if (reply.matches.length === 1) {
					stop("Barcode read from photo.");
					onMatch(reply.matches[0]);
				} else {
					stop(
						reply.matches.length > 1
							? "Different barcode values found. Compare them with the printed digits before choosing."
							: "No barcode detected in the photo. Try a sharper, closer photo or enter it manually.",
					);
					setCandidates(reply.matches);
				}
			};
			worker.onerror = fail;
			worker.onmessageerror = fail;
		} catch {
			fail();
		}
	}

	function onPhoto(event: Event) {
		const input = event.currentTarget as HTMLInputElement;
		const file = input.files?.[0];
		input.value = "";
		if (file) void scanPhoto(file);
	}

	return (
		<section aria-label="Camera barcode scanner">
			<h2 tabIndex={-1}>Scan barcode</h2>
			<p>
				Camera frames are processed locally. No photos or video are uploaded.
			</p>
			<div hidden={phase !== "starting" && phase !== "scanning"}>
				<video ref={video} muted playsInline aria-label="Live camera preview" />
			</div>
			{phase === "idle" ? (
				<button
					type="button"
					onClick={() => void start()}
					disabled={!available}
				>
					Start camera
				</button>
			) : phase === "photo" ? (
				<button type="button" onClick={() => stop("Photo scan cancelled.")}>
					Cancel photo scan
				</button>
			) : (
				<button type="button" onClick={() => stop("Camera stopped.")}>
					Stop camera
				</button>
			)}
			{phase === "scanning" && torchSupported && (
				<button
					type="button"
					disabled={torchPending || cameraControlPending}
					aria-pressed={torchOn}
					onClick={toggleTorch}
				>
					{torchOn ? "Turn flashlight off" : "Turn flashlight on"}
				</button>
			)}
			{cameras.length > 1 && phase !== "photo" && (
				<>
					<label htmlFor="scanner-camera">Camera</label>
					<select
						id="scanner-camera"
						value={selectedCamera}
						disabled={
							phase === "starting" || cameraControlPending || torchPending
						}
						onChange={(event) => {
							const id = event.currentTarget.value;
							setSelectedCamera(id);
							if (phase === "scanning") {
								stop("Switching camera…");
								void start(id);
							}
						}}
					>
						<option value="">Automatic rear camera</option>
						{cameras.map((camera, index) => (
							<option key={camera.deviceId} value={camera.deviceId}>
								{camera.label || `Camera ${index + 1}`}
							</option>
						))}
					</select>
				</>
			)}
			{phase === "scanning" && canRefocus && (
				<button
					type="button"
					disabled={cameraControlPending || torchPending}
					onClick={() =>
						void updateCameraControl({ focusMode: "single-shot" }, () =>
							setMessage("Refocus requested. Hold the barcode steady."),
						)
					}
				>
					Refocus camera
				</button>
			)}
			{phase === "scanning" && zoom && (
				<>
					<label htmlFor="scanner-zoom">
						Camera zoom ({zoom.value.toFixed(1)}×)
					</label>
					<input
						id="scanner-zoom"
						type="range"
						min={zoom.min}
						max={zoom.max}
						step={zoom.step}
						value={zoom.value}
						disabled={cameraControlPending || torchPending}
						onChange={(event) => {
							const value = Number(event.currentTarget.value);
							void updateCameraControl({ zoom: value }, () =>
								setZoom({ ...zoom, value }),
							);
						}}
					/>
				</>
			)}
			{nativeSupported !== null && (
				<p>
					Decoder:{" "}
					{nativeSupported
						? "ZXing + browser-native when available"
						: "ZXing (browser-native unavailable)"}
					{phase === "scanning" && cameraLabel ? ` · ${cameraLabel}` : ""}
				</p>
			)}
			{phase === "idle" && candidates.length > 1 && (
				<fieldset>
					<legend>Possible barcode values</legend>
					<p>
						Choose only the value that exactly matches the printed digits, or
						enter the barcode manually.
					</p>
					{candidates.map((candidate) => (
						<button
							key={candidate.code}
							type="button"
							onClick={() => {
								setCandidates([]);
								setMessage("Barcode selected from photo.");
								onMatch(candidate);
							}}
						>
							{candidate.code} ({candidate.format})
						</button>
					))}
				</fieldset>
			)}
			{photoAvailable && (
				<details>
					<summary>Scan a barcode from a photo</summary>
					<p>
						Include the entire barcode with its blank margins. Photos are
						processed locally.
					</p>
					<label htmlFor="barcode-photo-camera">Take a barcode photo</label>
					<input
						id="barcode-photo-camera"
						type="file"
						accept="image/jpeg,image/png,image/webp"
						capture="environment"
						disabled={phase !== "idle"}
						onChange={onPhoto}
					/>
					<label htmlFor="barcode-photo-file">Choose a barcode image</label>
					<input
						id="barcode-photo-file"
						type="file"
						accept="image/jpeg,image/png,image/webp"
						disabled={phase !== "idle"}
						onChange={onPhoto}
					/>
				</details>
			)}
			{!available && (
				<p>
					Live scanning is unavailable in this browser. Enter the barcode
					manually, scan a photo if available, or use the label text option.
				</p>
			)}
			<p aria-live="polite">{message}</p>
		</section>
	);
}
