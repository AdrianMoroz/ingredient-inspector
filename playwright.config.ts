import { defineConfig, devices } from "@playwright/test";

export default defineConfig({
	testDir: "./e2e",
	use: {
		baseURL: "http://127.0.0.1:4173",
	},
	projects: [
		{
			name: "chromium",
			testIgnore: ["**/pwa.spec.ts", "**/production.spec.ts"],
			use: { ...devices["Desktop Chrome"], serviceWorkers: "block" },
		},
		{
			name: "pwa",
			testMatch: "**/pwa.spec.ts",
			use: { ...devices["Desktop Chrome"], serviceWorkers: "allow" },
		},
	],
	webServer: {
		command:
			"npm run build -- --outDir dist-e2e && npm run preview -- --outDir dist-e2e --host 127.0.0.1",
		env: { VITE_PRODUCT_LOOKUP_ENABLED: "true" },
		url: "http://127.0.0.1:4173",
		reuseExistingServer: false,
	},
});
