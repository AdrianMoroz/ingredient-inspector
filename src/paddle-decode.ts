// PP-OCRv6 Small uses DB text detection and CTC recognition. This intentionally
// small implementation handles horizontal/rotated printed lines without OpenCV
// or JavaScript string evaluation. It is not the full Paddle desktop pipeline.
export type TextRegion = {
	cos: number;
	sin: number;
	left: number;
	top: number;
	width: number;
	height: number;
	x: number;
	y: number;
};

export const MAX_REGIONS = 128;

export function detectDimensions(width: number, height: number) {
	if (
		!Number.isFinite(width) ||
		!Number.isFinite(height) ||
		width < 1 ||
		height < 1
	)
		throw new Error("Invalid input dimensions");
	const scale = Math.min(
		736 / Math.min(width, height),
		1920 / Math.max(width, height),
	);
	return {
		width: Math.max(32, Math.round((width * scale) / 32) * 32),
		height: Math.max(32, Math.round((height * scale) / 32) * 32),
	};
}

/** Trace thresholded eight-connected DB regions; fit a rotated rectangle using
 * the component's principal axis. Expand by Paddle's area/perimeter unclip rule.
 * Fail rather than silently drop text if a pathological image exceeds our cap.
 */
export function detectRegions(
	map: Float32Array,
	width: number,
	height: number,
): TextRegion[] {
	if (
		!Number.isInteger(width) ||
		!Number.isInteger(height) ||
		width < 1 ||
		height < 1 ||
		width * height !== map.length ||
		map.length > 4_000_000
	)
		throw new Error("Invalid detection output");
	const seen = new Uint8Array(map.length);
	const queue = new Int32Array(map.length);
	const boxes: TextRegion[] = [];
	for (let first = 0; first < map.length; first++) {
		if (seen[first] || !(map[first] >= 0.2)) continue;
		let count = 1,
			head = 0,
			sumX = 0,
			sumY = 0,
			sumXX = 0,
			sumYY = 0,
			sumXY = 0,
			score = 0;
		queue[0] = first;
		seen[first] = 1;
		while (head < count) {
			const index = queue[head++];
			const x = index % width,
				y = Math.floor(index / width);
			sumX += x;
			sumY += y;
			sumXX += x * x;
			sumYY += y * y;
			sumXY += x * y;
			score += map[index];
			for (let dy = -1; dy <= 1; dy++) {
				for (let dx = -1; dx <= 1; dx++) {
					const nx = x + dx,
						ny = y + dy;
					if (nx < 0 || nx >= width || ny < 0 || ny >= height) continue;
					const next = ny * width + nx;
					if (!seen[next] && map[next] >= 0.2) {
						seen[next] = 1;
						queue[count++] = next;
					}
				}
			}
		}
		if (count < 12 || score / count < 0.45) continue;
		const x = sumX / count,
			y = sumY / count;
		const xx = sumXX / count - x * x,
			yy = sumYY / count - y * y,
			xy = sumXY / count - x * y;
		let angle = Math.atan2(2 * xy, xx - yy) / 2;
		// Near-square components do not have a meaningful principal axis.
		if (Math.hypot(xx - yy, 2 * xy) < 0.4 * (xx + yy)) angle = 0;
		const cos = Math.cos(angle),
			sin = Math.sin(angle);
		let left = Infinity,
			top = Infinity,
			right = -Infinity,
			bottom = -Infinity;
		for (let i = 0; i < count; i++) {
			const px = queue[i] % width,
				py = Math.floor(queue[i] / width);
			const u = cos * px + sin * py,
				v = -sin * px + cos * py;
			left = Math.min(left, u);
			right = Math.max(right, u);
			top = Math.min(top, v);
			bottom = Math.max(bottom, v);
		}
		const w = right - left + 1,
			h = bottom - top + 1;
		if (Math.min(w, h) < 3) continue;
		const pad = (1.4 * w * h) / (2 * (w + h));
		boxes.push({
			cos,
			sin,
			left: left - pad,
			top: top - pad,
			width: w + 2 * pad,
			height: h + 2 * pad,
			x,
			y,
		});
		if (boxes.length > MAX_REGIONS)
			throw new Error("Too many detected text regions; select a smaller area");
	}
	// Group fragments at approximately the same height before ordering left to right.
	const rows: TextRegion[][] = [];
	for (const box of boxes.sort((a, b) => a.y - b.y)) {
		const last = rows.at(-1);
		if (
			last &&
			Math.abs(box.y - last[0].y) <= Math.min(box.height, last[0].height) * 0.45
		)
			last.push(box);
		else rows.push([box]);
	}
	return rows.flatMap((row) => row.sort((a, b) => a.x - b.x));
}

/** Greedy CTC: collapse adjacent repeated classes, omit the leading blank.
 * A blank between identical characters preserves both characters.
 */
export function decodeCtc(
	data: Float32Array,
	steps: number,
	classes: number,
	dictionary: readonly string[],
): string {
	if (
		classes !== dictionary.length ||
		dictionary[0] !== "" ||
		data.length !== steps * classes
	)
		throw new Error("Unexpected recognition output");
	let previous = -1;
	let text = "";
	for (let step = 0; step < steps; step++) {
		let best = 0;
		const offset = step * classes;
		for (let k = 1; k < classes; k++)
			if (data[offset + k] > data[offset + best]) best = k;
		if (best !== previous && best !== 0) text += dictionary[best];
		previous = best;
	}
	return text.trim();
}
