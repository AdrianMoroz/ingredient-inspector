import { useEffect, useRef, useState } from "preact/hooks";
import { t } from "../i18n";
import { type CropRegion, FULL_REGION } from "./ocr-image";

type Point = { x: number; y: number };

export function LabelCrop({
	file,
	region,
	setRegion,
	disabled,
}: {
	file: File;
	region: CropRegion;
	setRegion: (region: CropRegion) => void;
	disabled: boolean;
}) {
	const [url, setUrl] = useState("");
	const [failed, setFailed] = useState(false);
	const drag = useRef<Point | null>(null);
	useEffect(() => {
		const local = URL.createObjectURL(file);
		setUrl(local);
		setFailed(false);
		return () => URL.revokeObjectURL(local);
	}, [file]);
	function point(event: PointerEvent): Point {
		const rect = (event.currentTarget as HTMLElement).getBoundingClientRect();
		const clamp = (n: number) => Math.min(1, Math.max(0, n));
		return {
			x: clamp((event.clientX - rect.left) / rect.width),
			y: clamp((event.clientY - rect.top) / rect.height),
		};
	}
	function select(event: PointerEvent) {
		const start = drag.current;
		if (!start) return;
		const end = point(event);
		if (Math.abs(end.x - start.x) < 0.02 || Math.abs(end.y - start.y) < 0.02)
			return;
		setRegion({
			left: Math.min(start.x, end.x),
			right: Math.max(start.x, end.x),
			top: Math.min(start.y, end.y),
			bottom: Math.max(start.y, end.y),
		});
	}
	return (
		<div class="label-crop">
			<p>
				{t(
					"Drag a box around the entire ingredient list, including the last line. Or use the whole photo.",
				)}
			</p>
			{url && !failed && (
				<div
					class="crop-preview"
					onPointerDown={(event) => {
						if (disabled || event.button !== 0 || !event.isPrimary) return;
						drag.current = point(event);
						event.currentTarget.setPointerCapture(event.pointerId);
					}}
					onPointerMove={(event) => {
						if (event.isPrimary && !disabled) select(event);
					}}
					onPointerUp={(event) => {
						if (event.isPrimary) {
							select(event);
							drag.current = null;
						}
					}}
					onPointerCancel={() => {
						drag.current = null;
					}}
				>
					<img
						src={url}
						alt={t("Selected ingredient label")}
						draggable={false}
						onError={() => setFailed(true)}
					/>
					<div
						class="crop-outline"
						style={{
							left: `${region.left * 100}%`,
							top: `${region.top * 100}%`,
							width: `${(region.right - region.left) * 100}%`,
							height: `${(region.bottom - region.top) * 100}%`,
						}}
					/>
				</div>
			)}
			{failed && (
				<p>
					{t(
						"Photo preview unavailable. Try another image, or read the whole photo.",
					)}
				</p>
			)}
			<details>
				<summary>{t("Adjust selection precisely")}</summary>
				{(["left", "top", "right", "bottom"] as const).map((edge) => (
					<label key={edge}>
						{t(
							(
								{
									left: "Left edge",
									right: "Right edge",
									top: "Top edge",
									bottom: "Bottom edge",
								} as const
							)[edge],
						)}{" "}
						({Math.round(region[edge] * 100)}%)
						<input
							type="range"
							min={0}
							max={100}
							step={1}
							value={region[edge] * 100}
							disabled={disabled}
							onInput={(event) => {
								const value = Number(event.currentTarget.value) / 100;
								const next = { ...region, [edge]: value };
								if (
									next.right - next.left >= 0.02 &&
									next.bottom - next.top >= 0.02
								)
									setRegion(next);
							}}
						/>
					</label>
				))}
			</details>
			<button
				type="button"
				disabled={disabled}
				onClick={() => setRegion(FULL_REGION)}
			>
				{t("Use whole photo")}
			</button>
		</div>
	);
}
