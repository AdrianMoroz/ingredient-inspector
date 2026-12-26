import { useCallback, useEffect, useRef, useState } from "preact/hooks";
import type { DecoderReply, ScanMatch } from "./scanner-protocol";

type Phase = "idle" | "starting" | "scanning";
type Session = {
	stream?: MediaStream;
	worker?: Worker;
	timer?: number;
};

export function CameraScanner({
	onMatch,
	available,
	onBrowserIssue,
}: {
	onMatch: (match: ScanMatch) => void;
	available: boolean;
	onBrowserIssue: () => void;
}) {
	const [phase, setPhase] = useState<Phase>("idle");
	const [message, setMessage] = useState("");
	const video = useRef<HTMLVideoElement>(null);
	const current = useRef<Session | null>(null);

	const release = useCallback(() => {
		const session = current.current;
		current.current = null;
		if (session?.timer !== undefined) window.clearTimeout(session.timer);
		session?.worker?.terminate();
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
			setMessage(reason);
		},
		[release],
	);

	useEffect(() => {
		const hide = () => {
			if (current.current) stop("Camera stopped. Start again to resume.");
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

	async function start() {
		if (current.current) return;
		if (!available || !navigator.mediaDevices?.getUserMedia) {
			setMessage(
				"Camera unavailable. Use manual barcode entry. Camera access requires HTTPS or localhost.",
			);
			return;
		}
		const session: Session = {};
		current.current = session;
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
					facingMode: { ideal: "environment" },
					width: { ideal: 1280 },
					height: { ideal: 720 },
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

			// Only one frame in flight; cap pixel count and pause between attempts.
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
					const scale = Math.min(
						1,
						1280 / Math.max(element.videoWidth, element.videoHeight),
					);
					const width = Math.max(1, Math.round(element.videoWidth * scale));
					const height = Math.max(1, Math.round(element.videoHeight * scale));
					if (canvas.width !== width || canvas.height !== height) {
						canvas.width = width;
						canvas.height = height;
					}
					ctx.drawImage(element, 0, 0, width, height);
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
					setMessage("Point the camera at one barcode.");
					schedule();
				} else if (reply.match) {
					stop("Camera stopped after scan.");
					onMatch(reply.match);
				} else {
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

	return (
		<section aria-label="Camera barcode scanner">
			<h2>Scan barcode</h2>
			<p>
				Camera frames are processed locally. No photos or video are uploaded.
			</p>
			<div hidden={phase === "idle"}>
				<video ref={video} muted playsInline aria-label="Live camera preview" />
			</div>
			{phase === "idle" ? (
				<button type="button" onClick={start} disabled={!available}>
					Start camera
				</button>
			) : (
				<button type="button" onClick={() => stop("Camera stopped.")}>
					Stop camera
				</button>
			)}
			{!available && (
				<p>
					Live scanning is unavailable in this browser. Enter the barcode
					manually or use the label text option.
				</p>
			)}
			<p aria-live="polite">{message}</p>
		</section>
	);
}
