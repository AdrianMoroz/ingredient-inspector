import { defineConfig, devices } from "@playwright/test";

// Tests the exact already-built production artifact, without rebuilding.
export default defineConfig({
	testDir: "./e2e",
	testMatch: ["**/pwa.spec.ts", "**/production.spec.ts"],
	use: { baseURL: "http://127.0.0.1:4173" },
	projects: [
		{
			name: "production",
			use: { ...devices["Desktop Chrome"], serviceWorkers: "allow" },
		},
	],
	webServer: {
		command: "npm run preview -- --host 127.0.0.1",
		env: { VITE_PRODUCT_LOOKUP_ENABLED: "false" },
		url: "http://127.0.0.1:4173",
		reuseExistingServer: false,
	},
});
