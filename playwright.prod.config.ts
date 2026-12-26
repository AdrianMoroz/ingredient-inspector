import { defineConfig, devices } from "@playwright/test";

// Tests the already-built production artifact with Cloudflare’s local runtime.
export default defineConfig({
	testDir: "./e2e",
	testMatch: ["**/pwa.spec.ts", "**/production.spec.ts"],
	use: { baseURL: "http://127.0.0.1:4174" },
	projects: [
		{
			name: "production",
			use: { ...devices["Desktop Chrome"], serviceWorkers: "allow" },
		},
	],
	webServer: {
		command:
			"./deployment/node_modules/.bin/wrangler dev --local --ip 127.0.0.1 --port 4174 --config wrangler.json",
		env: { WRANGLER_SEND_METRICS: "false" },
		timeout: 60000,
		url: "http://127.0.0.1:4174",
		reuseExistingServer: false,
	},
});
