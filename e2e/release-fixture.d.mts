export function startReleaseFixture(directory: string): Promise<{
	url: string;
	original: { version: string };
	next: { version: string };
	deploy: () => void;
	close: () => Promise<void>;
}>;
